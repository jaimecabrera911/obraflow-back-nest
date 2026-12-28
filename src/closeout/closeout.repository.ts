import { Injectable } from '@nestjs/common';
import { ApiError } from '../common/http/api-error.js';
import { isoUtc } from '../common/http/helpers.js';
import { insertStatusHistory, invalidTransition } from '../projects/status.repository.js';
import { DatabaseService } from '../database/database.service.js';
import type { DbTx } from '../database/transaction.js';

export interface CloseoutInput {
  deliveryNotes: string;
  warrantyMonths: number;
  signerName: string;
  signerIdNumber: string;
  clientSignature: string;
  ip: string;
  userAgent: string;
  /** Fecha del acta (AAAA-MM-DD); sin ella la entrega y la garantía corren desde ahora. */
  deliveryDate?: string;
}

export interface CloseoutRecord {
  deliveredAt: string;
  deliveryNotes: string;
  warrantyMonths: number;
  warrantyUntil: string;
  signerName: string;
}

interface CloseoutRow {
  delivered_at: string;
  delivery_notes: string;
  warranty_months: number;
  warranty_until: string;
  signer_name: string;
}

export interface CloseoutReadiness {
  /** Avance general de la obra (el mismo de la app); null si el cronograma no tiene tareas. */
  progressPercent: number | null;
  openTimeEntries: number;
  pendingChangeOrders: number;
  pendingExpenses: number;
}

/**
 * Avance: promedio de las tareas raíz; una raíz con subtareas vale el promedio (redondeado) de ellas.
 * Es el `overallProgress` de la app sobre el progreso efectivo que entrega el cronograma.
 */
const READINESS_SQL = `SELECT
  (SELECT ROUND(AVG(COALESCE(
      (SELECT ROUND(AVG(c.progress_pct)) FROM project_schedule_tasks c
        WHERE c.parent_id = t.id AND c.project_id = t.project_id AND c.tenant_id = t.tenant_id),
      t.progress_pct)))::int
    FROM project_schedule_tasks t WHERE t.project_id = $1 AND t.tenant_id = $2 AND t.parent_id IS NULL) AS progress_percent,
  (SELECT COUNT(*)::int FROM time_entries
    WHERE project_id = $1 AND tenant_id = $2 AND clock_out_at IS NULL) AS open_time_entries,
  (SELECT COUNT(*)::int FROM project_change_orders
    WHERE project_id = $1 AND tenant_id = $2 AND status IN ('draft', 'pending_signature')) AS pending_change_orders,
  (SELECT COUNT(*)::int FROM project_expenses
    WHERE project_id = $1 AND tenant_id = $2 AND approval_status = 'pending') AS pending_expenses`;

interface ReadinessRow {
  progress_percent: number | null;
  open_time_entries: number;
  pending_change_orders: number;
  pending_expenses: number;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Qué impide entregar, en palabras; vacío si nada. El saldo por cobrar no bloquea. */
export function closeoutBlockers(r: CloseoutReadiness): string[] {
  const blockers: string[] = [];
  if (r.progressPercent !== null && r.progressPercent < 100)
    blockers.push(`el avance de la obra es del ${r.progressPercent} % (debe ser 100 %)`);
  if (r.openTimeEntries > 0)
    blockers.push(plural(r.openTimeEntries, 'turno sin marcar salida', 'turnos sin marcar salida'));
  if (r.pendingChangeOrders > 0)
    blockers.push(plural(r.pendingChangeOrders, 'orden de cambio pendiente', 'órdenes de cambio pendientes'));
  if (r.pendingExpenses > 0)
    blockers.push(plural(r.pendingExpenses, 'gasto pendiente de aprobación', 'gastos pendientes de aprobación'));
  return blockers;
}

const COLUMNS = 'delivered_at, delivery_notes, warranty_months, warranty_until, signer_name';

const toRecord = (row: CloseoutRow): CloseoutRecord => ({
  deliveredAt: isoUtc(row.delivered_at),
  deliveryNotes: row.delivery_notes,
  warrantyMonths: row.warranty_months,
  warrantyUntil: isoUtc(row.warranty_until),
  signerName: row.signer_name,
});

@Injectable()
export class CloseoutRepository {
  constructor(private readonly db: DatabaseService) {}

  /** undefined si la obra no es del tenant. */
  async findProjectBudgetId(tenantId: string, projectId: string): Promise<string | null | undefined> {
    const { rows } = await this.db.query<{ budget_id: string | null }>(
      'SELECT budget_id FROM projects WHERE id = $1 AND tenant_id = $2',
      [projectId, tenantId],
    );
    return rows[0] ? rows[0].budget_id : undefined;
  }

  async find(tenantId: string, projectId: string): Promise<CloseoutRecord | null> {
    const { rows } = await this.db.query<CloseoutRow>(
      `SELECT ${COLUMNS} FROM project_closeouts WHERE tenant_id = $1 AND project_id = $2`,
      [tenantId, projectId],
    );
    return rows[0] ? toRecord(rows[0]) : null;
  }

  async readiness(tenantId: string, projectId: string, db: Pick<DbTx, 'query'> = this.db): Promise<CloseoutReadiness> {
    const { rows } = await db.query<ReadinessRow>(READINESS_SQL, [projectId, tenantId]);
    return {
      progressPercent: rows[0].progress_percent,
      openTimeEntries: rows[0].open_time_entries,
      pendingChangeOrders: rows[0].pending_change_orders,
      pendingExpenses: rows[0].pending_expenses,
    };
  }

  /** Bloquea la obra: no se cierra dos veces ni con algo de la lista de verificación sin resolver. */
  async close(tenantId: string, projectId: string, userId: string, input: CloseoutInput): Promise<CloseoutRecord> {
    return this.db.transaction((tx) => this.closeWithin(tx, tenantId, projectId, userId, input));
  }

  /** El cierre dentro de una transacción ajena (acta final). */
  async closeWithin(
    tx: DbTx,
    tenantId: string,
    projectId: string,
    userId: string,
    input: CloseoutInput,
  ): Promise<CloseoutRecord> {
    const project = await tx.query<{ status: string }>(
      'SELECT status FROM projects WHERE id = $1 AND tenant_id = $2 FOR UPDATE',
      [projectId, tenantId],
    );
    if (project.rows.length === 0) throw new ApiError(404, 'NOT_FOUND', 'Proyecto no encontrado');
    const existing = await tx.query('SELECT 1 FROM project_closeouts WHERE project_id = $1 AND tenant_id = $2', [
      projectId,
      tenantId,
    ]);
    if (existing.rows.length > 0) throw new ApiError(409, 'ALREADY_CLOSED', 'La obra ya fue entregada y cerrada');
    const from = project.rows[0].status;
    if (from !== 'review') throw invalidTransition(from, 'completed');
    const blockers = closeoutBlockers(await this.readiness(tenantId, projectId, tx));
    if (blockers.length > 0) {
      throw new ApiError(409, 'CLOSEOUT_PENDING', `No se puede entregar la obra: ${blockers.join('; ')}.`);
    }
    const { rows } = await tx.query<CloseoutRow>(
      `INSERT INTO project_closeouts (tenant_id, project_id, delivery_notes, warranty_months, signer_name,
         signer_id_number, client_signature, signer_ip, signer_user_agent, warranty_until, created_by, delivered_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9,
         COALESCE(($11::date + time '12:00') AT TIME ZONE 'America/Bogota', now()) + make_interval(months => $4), $10,
         COALESCE(($11::date + time '12:00') AT TIME ZONE 'America/Bogota', now()))
       RETURNING ${COLUMNS}`,
      [
        tenantId,
        projectId,
        input.deliveryNotes,
        input.warrantyMonths,
        input.signerName,
        input.signerIdNumber,
        input.clientSignature,
        input.ip,
        input.userAgent,
        userId,
        input.deliveryDate ?? null,
      ],
    );
    await tx.query("UPDATE projects SET status = 'completed' WHERE id = $1 AND tenant_id = $2", [projectId, tenantId]);
    await insertStatusHistory(tx, tenantId, projectId, {
      from,
      to: 'completed',
      note: `Acta de entrega firmada por ${input.signerName}`,
      userId,
    });
    return toRecord(rows[0]);
  }
}
