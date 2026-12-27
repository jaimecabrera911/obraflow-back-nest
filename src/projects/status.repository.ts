import { Injectable } from '@nestjs/common';
import { ApiError } from '../common/http/api-error.js';
import { isoUtc } from '../common/http/helpers.js';
import { DatabaseService } from '../database/database.service.js';
import type { DbTx } from '../database/transaction.js';
import { canTransition, type ProjectStatus, statusLabel } from './lifecycle.js';

export interface StatusHistoryEntry {
  id: string;
  from: string;
  to: string;
  note: string;
  userId: string | null;
  userName: string;
  createdAt: string;
}

export const invalidTransition = (from: string, to: ProjectStatus) =>
  new ApiError(409, 'INVALID_TRANSITION', `No se puede pasar de "${statusLabel(from)}" a "${statusLabel(to)}".`);

export async function insertStatusHistory(
  tx: DbTx,
  tenantId: string,
  projectId: string,
  /** `userId` null: el cambio lo originó la firma del cliente. */
  change: { from: string; to: ProjectStatus; note: string; userId: string | null },
): Promise<void> {
  await tx.query(
    `INSERT INTO project_status_history (tenant_id, project_id, from_status, to_status, note, user_id)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [tenantId, projectId, change.from, change.to, change.note, change.userId],
  );
}

@Injectable()
export class ProjectStatusRepository {
  constructor(private readonly db: DatabaseService) {}

  async findProject(tenantId: string, projectId: string): Promise<{ status: string; budgetId: string | null } | null> {
    const { rows } = await this.db.query<{ status: string; budget_id: string | null }>(
      'SELECT status, budget_id FROM projects WHERE id = $1 AND tenant_id = $2',
      [projectId, tenantId],
    );
    return rows[0] ? { status: rows[0].status, budgetId: rows[0].budget_id } : null;
  }

  /** Bloquea la obra y aplica la transición y su historial en la misma transacción. */
  async transition(
    tenantId: string,
    projectId: string,
    to: ProjectStatus,
    note: string,
    userId: string,
  ): Promise<void> {
    await this.db.transaction(async (tx) => {
      const { rows } = await tx.query<{ status: string }>(
        'SELECT status FROM projects WHERE id = $1 AND tenant_id = $2 FOR UPDATE',
        [projectId, tenantId],
      );
      const from = rows[0]?.status;
      if (!from) throw new ApiError(404, 'NOT_FOUND', 'El proyecto no existe');
      if (!canTransition(from, to)) throw invalidTransition(from, to);
      if (to === 'liquidated') await this.assertNothingPending(tx, tenantId, projectId);
      await tx.query('UPDATE projects SET status = $3, updated_at = now() WHERE id = $1 AND tenant_id = $2', [
        projectId,
        tenantId,
        to,
      ]);
      await insertStatusHistory(tx, tenantId, projectId, { from, to, note, userId });
    });
  }

  private async assertNothingPending(tx: DbTx, tenantId: string, projectId: string): Promise<void> {
    const { rows } = await tx.query<{ pending: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM project_change_orders
                      WHERE project_id = $1 AND tenant_id = $2 AND status IN ('draft', 'pending_signature'))
           OR EXISTS (SELECT 1 FROM project_expenses
                      WHERE project_id = $1 AND tenant_id = $2 AND approval_status = 'pending') AS pending`,
      [projectId, tenantId],
    );
    if (rows[0]?.pending) {
      throw new ApiError(409, 'LIQUIDATION_PENDING', 'Hay órdenes de cambio o gastos pendientes por resolver');
    }
  }

  async history(tenantId: string, projectId: string): Promise<StatusHistoryEntry[]> {
    const { rows } = await this.db.query<{
      id: string;
      from_status: string;
      to_status: string;
      note: string;
      user_id: string | null;
      user_name: string | null;
      created_at: string;
    }>(
      `SELECT h.id, h.from_status, h.to_status, h.note, h.user_id, u.name AS user_name, h.created_at
       FROM project_status_history h LEFT JOIN users u ON u.id = h.user_id
       WHERE h.tenant_id = $1 AND h.project_id = $2 ORDER BY h.created_at DESC`,
      [tenantId, projectId],
    );
    return rows.map((row) => ({
      id: row.id,
      from: row.from_status,
      to: row.to_status,
      note: row.note,
      userId: row.user_id,
      userName: row.user_name ?? '',
      createdAt: isoUtc(row.created_at),
    }));
  }
}
