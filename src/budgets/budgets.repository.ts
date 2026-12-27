import type { DbTx } from '../database/transaction.js';
import { randomUUID } from 'node:crypto';
import { insertStatusHistory } from '../projects/status.repository.js';
import { DEAL_STAGES } from '../crm/deals/deals.types.js';
import { Injectable } from '@nestjs/common';
import { escapeLike, isoUtc } from '../common/http/helpers.js';
import { DatabaseService } from '../database/database.service.js';
import type { SaveBudgetInput } from './budgets.dto.js';

export interface Budget {
  id: string;
  code?: string;
  proposalCode?: string;
  leadId?: string;
  dealId?: string;
  clientName: string;
  title: string;
  version: number;
  status: string;
  taxScheme: string;
  adminPercentage: number;
  contingencyPercentage: number;
  utilityPercentage: number;
  vatPercentage: number;
  sellerCommissionPercentage: number;
  sellerName?: string;
  chapters: unknown[];
  paymentAgreements: unknown[];
  signature?: Record<string, unknown>;
  sentAt?: string;
  openedAt?: string;
  changesRequestedAt?: string;
  changeRequestComment?: string;
  changeRequestedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface BudgetListQuery {
  dealId: string;
  search: string;
}

interface BudgetRow {
  changes_requested_at?: string | null;
  change_request_comment?: string | null;
  change_requested_by?: string | null;
  id: string;
  code: string | null;
  proposal_code: string | null;
  lead_id: string | null;
  deal_id: string | null;
  client_name: string;
  title: string;
  version: number;
  status: string;
  tax_scheme: string;
  admin_percentage: number;
  contingency_percentage: number;
  utility_percentage: number;
  vat_percentage: number;
  seller_commission_percentage: number;
  seller_name: string | null;
  chapters: unknown[] | null;
  payment_agreements: unknown[] | null;
  signature: Record<string, unknown> | null;
  sent_at?: string | null;
  opened_at?: string | null;
  created_at: string;
  updated_at: string;
}

/** Igual que selectCols del Go. `COALESCE` lleva alias `lead_id` para leerlo por nombre. */
const SELECT_COLS = `id, code, proposal_code, COALESCE(deal_id::text, lead_ref) AS lead_id, deal_id::text, client_name, title, version, status, tax_scheme, admin_percentage, contingency_percentage, utility_percentage, vat_percentage, seller_commission_percentage, seller_name, chapters, payment_agreements, signature, sent_at, opened_at, changes_requested_at, change_request_comment, change_requested_by, created_at, updated_at`;

const PROPOSAL_STATUSES = new Set(['sent', 'approved', 'frozen']);

function toBudget(row: BudgetRow): Budget {
  return {
    id: row.id,
    ...(row.code ? { code: row.code } : {}),
    ...(row.proposal_code ? { proposalCode: row.proposal_code } : {}),
    ...(row.lead_id !== null ? { leadId: row.lead_id } : {}),
    ...(row.deal_id !== null ? { dealId: row.deal_id } : {}),
    clientName: row.client_name,
    title: row.title,
    version: row.version,
    status: row.status,
    taxScheme: row.tax_scheme,
    adminPercentage: row.admin_percentage,
    contingencyPercentage: row.contingency_percentage,
    utilityPercentage: row.utility_percentage,
    vatPercentage: row.vat_percentage,
    sellerCommissionPercentage: row.seller_commission_percentage,
    ...(row.seller_name !== null ? { sellerName: row.seller_name } : {}),
    chapters: row.chapters ?? [],
    paymentAgreements: row.payment_agreements ?? [],
    ...(row.signature !== null ? { signature: row.signature } : {}),
    ...(row.sent_at ? { sentAt: isoUtc(row.sent_at) } : {}),
    ...(row.opened_at ? { openedAt: isoUtc(row.opened_at) } : {}),
    ...(row.changes_requested_at ? { changesRequestedAt: isoUtc(row.changes_requested_at) } : {}),
    ...(row.change_request_comment ? { changeRequestComment: row.change_request_comment } : {}),
    ...(row.change_requested_by ? { changeRequestedBy: row.change_requested_by } : {}),
    createdAt: isoUtc(row.created_at),
    updatedAt: isoUtc(row.updated_at),
  };
}

/** Partida de capítulo tal como la lee Go (json.Unmarshal tolerante: tipos erróneos = cero). */
interface SeedItem {
  quantity: number;
  unitCost: number;
  unitCostSnake: number;
}

interface SeedChapter {
  name: string;
  orderIndex: number;
  orderSnake: number;
  items: SeedItem[];
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Clave JSON como Go: coincidencia exacta y, si no, sin distinguir mayúsculas. */
function pick(obj: Record<string, unknown>, key: string): unknown {
  if (key in obj) return obj[key];
  const found = Object.keys(obj).find(
    (k) => k.toLowerCase() === key.toLowerCase(),
  );
  return found === undefined ? undefined : obj[found];
}

const asNumber = (v: unknown): number => (typeof v === 'number' ? v : 0);
const asInt = (v: unknown): number =>
  typeof v === 'number' && Number.isInteger(v) ? v : 0;
const asString = (v: unknown): string => (typeof v === 'string' ? v : '');

/** Equivale a unmarshal de Go en approvedChapterSeed: un elemento no objeto da un capítulo vacío. */
function seedChapters(raw: unknown[]): SeedChapter[] {
  return raw.map((entry) => {
    const chapter = isObject(entry) ? entry : {};
    const items = pick(chapter, 'items');
    return {
      name: asString(pick(chapter, 'name')),
      orderIndex: asInt(pick(chapter, 'orderIndex')),
      orderSnake: asInt(pick(chapter, 'order_index')),
      items: (Array.isArray(items) ? items : []).map((item) => {
        const it = isObject(item) ? item : {};
        return {
          quantity: asNumber(pick(it, 'quantity')),
          unitCost: asNumber(pick(it, 'unitCostInternal')),
          unitCostSnake: asNumber(pick(it, 'unit_cost_internal')),
        };
      }),
    };
  });
}

/** Costo unitario: el camelCase y, si es 0, el snake_case (como en Go). */
const unitCostOf = (item: SeedItem): number =>
  item.unitCost === 0 ? item.unitCostSnake : item.unitCost;

const BEFORE_BUDGETING = DEAL_STAGES.slice(0, DEAL_STAGES.indexOf('budgeting'));

interface DealForProject {
  project_id: string | null;
  branch_id: string | null;
  client_id: string | null;
  address: string | null;
  city: string | null;
}

@Injectable()
export class BudgetsRepository {
  constructor(private readonly db: DatabaseService) {}

  async dealExistsForTenant(
    dealId: string,
    tenantId: string,
  ): Promise<boolean> {
    const { rows } = await this.db.query<{ exists: boolean }>(
      'SELECT EXISTS (SELECT 1 FROM crm_deals WHERE id = $1 AND tenant_id = $2)',
      [dealId, tenantId],
    );
    return rows[0]?.exists === true;
  }

  /** Solo avanza: desde etapas anteriores a presupuesto. Ganados, perdidos y posteriores no se tocan. */
  async moveDealToBudgeting(tenantId: string, dealId: string): Promise<void> {
    await this.db.query(
      `UPDATE crm_deals SET stage = 'budgeting', lost_reason = NULL, updated_at = now()
       WHERE id = $1 AND tenant_id = $2 AND stage = ANY($3::text[])`,
      [dealId, tenantId, BEFORE_BUDGETING],
    );
  }

  async list(tenantId: string, query: BudgetListQuery): Promise<Budget[]> {
    const where = ['tenant_id = $1'];
    const args: unknown[] = [tenantId];
    if (query.dealId) {
      args.push(query.dealId);
      where.push(`deal_id = $${args.length}`);
    }
    if (query.search) {
      args.push(`%${escapeLike(query.search)}%`);
      const p = `$${args.length}`;
      where.push(`(title ILIKE ${p} OR client_name ILIKE ${p})`);
    }
    const { rows } = await this.db.query<BudgetRow>(
      `SELECT ${SELECT_COLS} FROM budgets WHERE ${where.join(' AND ')} ORDER BY updated_at DESC`,
      args,
    );
    return rows.map(toBudget);
  }

  async findById(id: string, tenantId: string): Promise<Budget | null> {
    const { rows } = await this.db.query<BudgetRow>(
      `SELECT ${SELECT_COLS} FROM budgets WHERE id = $1 AND tenant_id = $2`,
      [id, tenantId],
    );
    return rows[0] ? toBudget(rows[0]) : null;
  }

  private async nextSequenceCode(
    tx: { query: DatabaseService['query'] },
    table: 'tenant_budget_sequences' | 'tenant_proposal_sequences',
    prefix: 'PRE' | 'PRO',
    tenantId: string,
  ): Promise<string> {
    const { rows } = await tx.query<{ seq: number }>(
      `
        INSERT INTO ${table} (tenant_id, next_number)
        VALUES ($1, 2)
        ON CONFLICT (tenant_id) DO UPDATE
        SET next_number = ${table}.next_number + 1,
            updated_at = NOW()
        RETURNING next_number - 1 AS seq
      `,
      [tenantId],
    );
    return `${prefix}${String(rows[0].seq).padStart(6, '0')}`;
  }

  async create(
    tenantId: string,
    userId: string,
    input: SaveBudgetInput,
  ): Promise<Budget> {
    return this.db.transaction(async (tx) => {
      const code = await this.nextSequenceCode(
        tx,
        'tenant_budget_sequences',
        'PRE',
        tenantId,
      );
      const proposalCode = PROPOSAL_STATUSES.has(input.status)
        ? await this.nextSequenceCode(
            tx,
            'tenant_proposal_sequences',
            'PRO',
            tenantId,
          )
        : null;
      const { rows } = await tx.query<BudgetRow>(
        `
		INSERT INTO budgets (
			id, code, proposal_code, tenant_id, deal_id, lead_ref, client_name, title, version, status, tax_scheme,
			admin_percentage, contingency_percentage, utility_percentage, vat_percentage, seller_commission_percentage,
			seller_name, chapters, payment_agreements, signature, created_by, created_at, updated_at, sent_at
		)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18::jsonb, $19::jsonb, $20::jsonb, $21, $22, $22, $23)
		RETURNING ${SELECT_COLS}`,
        [
          input.id ?? randomUUID(),
          code,
          proposalCode,
          tenantId,
          input.dealId,
          input.leadRef || null,
          input.clientName,
          input.title,
          input.version,
          input.status,
          input.taxScheme,
          input.adminPercentage,
          input.contingencyPercentage,
          input.utilityPercentage,
          input.vatPercentage,
          input.sellerCommissionPercentage,
          input.sellerName,
          JSON.stringify(input.chapters),
          JSON.stringify(input.paymentAgreements),
          nullableJson(input.signature),
          userId,
          new Date(),
          input.status === 'sent' ? new Date() : null,
        ],
      );
      return toBudget(rows[0]);
    });
  }

  async update(
    id: string,
    tenantId: string,
    input: SaveBudgetInput,
  ): Promise<Budget | null> {
    return this.db.transaction(async (tx) => {
      let generatedProposalCode: string | null = null;
      if (PROPOSAL_STATUSES.has(input.status)) {
        const existing = (
          await tx.query<{ proposal_code: string | null }>(
            `SELECT proposal_code FROM budgets WHERE id = $1 AND tenant_id = $2 AND status NOT IN ('approved', 'frozen') FOR UPDATE`,
            [id, tenantId],
          )
        ).rows[0];
        if (existing && !existing.proposal_code) {
          generatedProposalCode = await this.nextSequenceCode(
            tx,
            'tenant_proposal_sequences',
            'PRO',
            tenantId,
          );
        }
      }

      const { rows } = await tx.query<BudgetRow>(
        `
		UPDATE budgets
		SET deal_id = COALESCE($1, deal_id),
		    lead_ref = COALESCE($2, lead_ref),
		    client_name = $3,
		    title = $4,
		    version = $5,
		    status = $6,
		    tax_scheme = $7,
		    admin_percentage = $8,
		    contingency_percentage = $9,
		    utility_percentage = $10,
		    vat_percentage = $11,
		    seller_commission_percentage = $12,
		    seller_name = COALESCE($13, seller_name),
		    chapters = $14::jsonb,
		    payment_agreements = $15::jsonb,
		    signature = $16::jsonb,
		    proposal_code = COALESCE(proposal_code, $17),
		    sent_at = CASE WHEN $6 = 'sent' THEN COALESCE(sent_at, now()) ELSE sent_at END,
		    updated_at = $18
		WHERE id = $19 AND tenant_id = $20 AND status NOT IN ('approved', 'frozen')
		RETURNING ${SELECT_COLS}`,
        [
          input.dealId,
          input.leadRef || null,
          input.clientName,
          input.title,
          input.version,
          input.status,
          input.taxScheme,
          input.adminPercentage,
          input.contingencyPercentage,
          input.utilityPercentage,
          input.vatPercentage,
          input.sellerCommissionPercentage,
          input.sellerName,
          JSON.stringify(input.chapters),
          JSON.stringify(input.paymentAgreements),
          nullableJson(input.signature),
          generatedProposalCode,
          new Date(),
          id,
          tenantId,
        ],
      );
      return rows[0] ? toBudget(rows[0]) : null;
    });
  }

  /** Al compartir la propuesta: draft pasa a sent (con consecutivo) y queda la fecha de envío. */
  /** Mismo consecutivo por empresa que el alta directa de obras. */
  private async nextProjectCode(tx: DbTx, tenantId: string): Promise<string> {
    const { rows } = await tx.query<{ project_number: number }>(
      `INSERT INTO tenant_project_sequences (tenant_id, next_number) VALUES ($1, 2)
       ON CONFLICT (tenant_id) DO UPDATE SET next_number = tenant_project_sequences.next_number + 1
       RETURNING next_number - 1 AS project_number`,
      [tenantId],
    );
    return `P${String(rows[0].project_number).padStart(7, '0')}`;
  }

  /** Un enlace nuevo tras pedir cambios es una versión nueva de la propuesta. */
  async startNewVersionIfChangesRequested(tenantId: string, id: string): Promise<void> {
    await this.db.query(
      `UPDATE budgets SET version = version + 1, changes_requested_at = NULL, change_request_comment = NULL,
         change_requested_by = NULL, updated_at = now()
       WHERE id = $1 AND tenant_id = $2 AND changes_requested_at IS NOT NULL AND status NOT IN ('approved', 'frozen')`,
      [id, tenantId],
    );
  }

  async markSent(tenantId: string, id: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const current = (
        await tx.query<{ status: string; proposal_code: string | null }>(
          'SELECT status, proposal_code FROM budgets WHERE id = $1 AND tenant_id = $2 FOR UPDATE',
          [id, tenantId],
        )
      ).rows[0];
      if (!current || (current.status !== 'draft' && current.status !== 'sent')) return;
      const proposalCode = current.proposal_code
        ? null
        : await this.nextSequenceCode(tx, 'tenant_proposal_sequences', 'PRO', tenantId);
      await tx.query(
        `UPDATE budgets SET status = 'sent', sent_at = COALESCE(sent_at, now()),
           proposal_code = COALESCE(proposal_code, $3), updated_at = now()
         WHERE id = $1 AND tenant_id = $2`,
        [id, tenantId, proposalCode],
      );
    });
  }

  async delete(id: string, tenantId: string): Promise<boolean> {
    const result = await this.db.query(
      "DELETE FROM budgets WHERE id = $1 AND tenant_id = $2 AND status NOT IN ('approved', 'frozen')",
      [id, tenantId],
    );
    return (result.rowCount ?? 0) > 0;
  }

  /**
   * Al aprobar (o congelar) un presupuesto crea una obra con sus capítulos de costo, una sola vez.
   * Igual que EnsureProjectForApprovedBudget de Go: la comprobación de existencia va fuera de la
   * transacción y el cálculo es en float64 con initial_budget truncado (int64).
   */
  async ensureProjectForApprovedBudget(
    tenantId: string,
    budget: Budget,
  ): Promise<void> {
    if (budget.status !== 'approved' && budget.status !== 'frozen') return;

    const { rows } = await this.db.query<{ exists: boolean }>(
      'SELECT EXISTS (SELECT 1 FROM projects WHERE tenant_id = $1 AND budget_id = $2)',
      [tenantId, budget.id],
    );
    if (rows[0]?.exists === true) return;

    const chapters = seedChapters(budget.chapters);
    let totalDirectCost = 0;
    for (const chapter of chapters)
      for (const item of chapter.items)
        totalDirectCost += item.quantity * unitCostOf(item);

    await this.db.transaction(async (tx) => {
      // Bloquea el trato: dos aprobaciones simultáneas no crean dos obras.
      const deal = budget.dealId
        ? (
            await tx.query<DealForProject>(
              `SELECT d.project_id, d.branch_id, c.id AS client_id, c.address, c.city FROM crm_deals d
               LEFT JOIN crm_clients c ON c.id = d.client_id AND c.tenant_id = d.tenant_id
               WHERE d.id = $1 AND d.tenant_id = $2 FOR UPDATE OF d`,
              [budget.dealId, tenantId],
            )
          ).rows[0]
        : undefined;
      const dealId = deal ? budget.dealId : null;
      // La aprobación del cliente gana el trato, aunque estuviera perdido. Igual que el cambio manual de etapa.
      if (dealId) {
        await tx.query(
          `UPDATE crm_deals SET stage = 'won', lost_reason = NULL, updated_at = now()
           WHERE id = $1 AND tenant_id = $2 AND stage <> 'won'`,
          [dealId, tenantId],
        );
      }

      const existing = dealId
        ? (
            await tx.query<{ id: string; budget_id: string | null; status: string }>(
              `SELECT id, budget_id, status FROM projects
               WHERE tenant_id = $1 AND (deal_id = $2 OR id = $3::uuid)
               ORDER BY (id = $3::uuid) DESC NULLS LAST, created_at LIMIT 1 FOR UPDATE`,
              [tenantId, dealId, deal?.project_id ?? null],
            )
          ).rows[0]
        : undefined;
      // La obra del trato ya tiene su presupuesto: no se toca ni se crea otra.
      if (existing?.budget_id) return;

      const initialBudget = Math.trunc(totalDirectCost);
      let projectId: string;
      let needsChapters = true;
      if (existing) {
        projectId = existing.id;
        const status = existing.status === 'study' ? 'approved' : existing.status;
        await tx.query(
          `UPDATE projects SET budget_id = $3, deal_id = COALESCE(deal_id, $4), initial_budget = $5, status = $6,
             client_id = COALESCE(client_id, $7), branch_id = COALESCE(branch_id, $8), updated_at = now()
           WHERE id = $1 AND tenant_id = $2`,
          [projectId, tenantId, budget.id, dealId, initialBudget, status, deal?.client_id ?? null, deal?.branch_id ?? null],
        );
        if (status !== existing.status) {
          await insertStatusHistory(tx, tenantId, projectId, {
            from: existing.status,
            to: 'approved',
            note: 'Presupuesto aprobado por el cliente',
            userId: null,
          });
        }
        const seeded = await tx.query('SELECT 1 FROM project_costing_chapters WHERE project_id = $1 AND tenant_id = $2 LIMIT 1', [
          projectId,
          tenantId,
        ]);
        needsChapters = !seeded.rows.length;
      } else {
        const address = [deal?.address, deal?.city].filter(Boolean).join(', ').trim();
        const code = await this.nextProjectCode(tx, tenantId);
        const created = await tx.query<{ id: string }>(
          `
		INSERT INTO projects (tenant_id, budget_id, code, name, address, client_name, status, currency, initial_budget, client_id, branch_id, deal_id)
		VALUES ($1, $2, $3, $4, $5, $6, 'approved', 'COP', $7, $8, $9, $10)
		RETURNING id`,
          [
            tenantId,
            budget.id,
            code,
            budget.title,
            address || 'Dirección por confirmar',
            budget.clientName,
            initialBudget,
            deal?.client_id ?? null,
            deal?.branch_id ?? null,
            dealId,
          ],
        );
        projectId = created.rows[0].id;
      }

      if (dealId) {
        await tx.query(
          'UPDATE crm_deals SET project_id = $1, updated_at = now() WHERE id = $2 AND tenant_id = $3 AND project_id IS NULL',
          [projectId, dealId, tenantId],
        );
        await tx.query(
          'UPDATE design_projects SET project_id = $1, updated_at = now() WHERE tenant_id = $2 AND deal_id = $3 AND project_id IS NULL',
          [projectId, tenantId, dealId],
        );
      }

      if (!needsChapters) return;
      for (const [idx, chapter] of chapters.entries()) {
        let orderIdx = chapter.orderIndex;
        if (orderIdx === 0) orderIdx = chapter.orderSnake;
        if (orderIdx === 0) orderIdx = idx + 1;
        let baseCost = 0;
        for (const item of chapter.items)
          baseCost += item.quantity * unitCostOf(item);
        await tx.query(
          `
		INSERT INTO project_costing_chapters (tenant_id, project_id, order_index, name, base_cost)
		VALUES ($1, $2, $3, $4, $5)`,
          [tenantId, projectId, orderIdx, chapter.name, baseCost],
        );
      }
    });
  }
}

/** nullableJSON de Go: ausente o null -> SQL NULL. */
function nullableJson(value: Record<string, unknown> | null): string | null {
  return value === null ? null : JSON.stringify(value);
}
