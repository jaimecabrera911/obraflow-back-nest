import { Injectable } from '@nestjs/common';
import { ApiError } from '../common/http/api-error.js';
import { isoUtc, isUniqueViolation } from '../common/http/helpers.js';
import { DatabaseService } from '../database/database.service.js';
import type {
  ApprovedQuote,
  ApprovedQuoteItem,
  BudgetItemResponse,
  CreateDirectProjectInput,
  DealRecord,
  ProjectResponse,
  ProjectRow,
} from './projects.types.js';

/** Columnas de `projects` en el mismo orden que el Go (SELECT y RETURNING). */
const PROJECT_COLUMNS = `id, COALESCE(branch_id::text, ''), COALESCE(client_id::text, ''), deal_id, budget_id, code, name, address, client_name, status, currency, initial_budget, start_date, estimated_end_date, created_at`;

interface BudgetItemRow {
  id: string;
  position: number;
  category: string;
  description: string;
  unit: string;
  quantity: number;
  unit_price: number;
  total_price: number;
}

interface ChapterItemSeed {
  quantity: number;
  unitCost: number;
  unitCostSnake: number;
}

interface ChapterSeed {
  name: string;
  orderIndex: number;
  orderSnake: number;
  items: ChapterItemSeed[];
}

const DUPLICATE_CODE = () =>
  new ApiError(
    409,
    'PROJECT_CODE_ALREADY_EXISTS',
    'Ya existe un proyecto con ese código',
  );

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const asNumber = (v: unknown): number => (typeof v === 'number' ? v : 0);
const asInt = (v: unknown): number => (Number.isInteger(v) ? (v as number) : 0);
const asString = (v: unknown): string => (typeof v === 'string' ? v : '');

/**
 * Lee `budgets.chapters` como lo hace el json.Unmarshal de Go: un elemento que no es objeto
 * cuenta como capítulo vacío, y cada campo con tipo distinto se queda en cero.
 */
function parseChapters(raw: unknown): ChapterSeed[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((chapter) => {
    const obj = isPlainObject(chapter) ? chapter : {};
    const items = Array.isArray(obj.items)
      ? obj.items.map((item) => {
          const it = isPlainObject(item) ? item : {};
          return {
            quantity: asNumber(it.quantity),
            unitCost: asNumber(it.unitCostInternal),
            unitCostSnake: asNumber(it.unit_cost_internal),
          };
        })
      : [];
    return {
      name: asString(obj.name),
      orderIndex: asInt(obj.orderIndex),
      orderSnake: asInt(obj.order_index),
      items,
    };
  });
}

function unitCostOf(item: ChapterItemSeed): number {
  return item.unitCost === 0 ? item.unitCostSnake : item.unitCost;
}

function chapterBaseCost(chapter: ChapterSeed): number {
  let total = 0;
  for (const item of chapter.items) total += item.quantity * unitCostOf(item);
  return total;
}

function toProjectResponse(
  row: ProjectRow,
  budgetItemsCount: number,
): ProjectResponse {
  return {
    id: row.id,
    branchId: row.branch_id,
    clientId: row.client_id,
    dealId: row.deal_id ?? null,
    // Go: BudgetID *string con omitempty -> la clave solo aparece con valor.
    ...(row.budget_id != null ? { budgetId: row.budget_id } : {}),
    code: row.code,
    name: row.name,
    address: row.address,
    clientName: row.client_name,
    status: row.status,
    currency: row.currency,
    initialBudget: row.initial_budget,
    budgetItemsCount,
    startDate: isoUtc(row.start_date),
    estimatedEndDate: isoUtc(row.estimated_end_date),
    createdAt: isoUtc(row.created_at),
  };
}

function toBudgetItem(row: BudgetItemRow): BudgetItemResponse {
  return {
    id: row.id,
    position: row.position,
    category: row.category,
    description: row.description,
    unit: row.unit,
    quantity: row.quantity,
    unitPrice: row.unit_price,
    totalPrice: row.total_price,
  };
}

export interface ProjectWithBudget {
  project: ProjectResponse;
  budgetItems: BudgetItemResponse[];
}

export interface CreateProjectFromDealValues {
  branchId: string;
  clientId: string;
  code: string;
  name: string;
  status: string;
  currency: string;
  initialBudget: number;
  startDate: Date | null;
  estimatedEndDate: Date | null;
}

@Injectable()
export class ProjectsRepository {
  constructor(private readonly db: DatabaseService) {}

  async findDealForTenant(
    dealId: string,
    tenantId: string,
  ): Promise<DealRecord | null> {
    const { rows } = await this.db.query<{
      id: string;
      branch_id: string;
      client_id: string;
      title: string;
      project_id: string | null;
    }>(
      `
		SELECT id, branch_id, client_id, title, project_id
		FROM crm_deals WHERE id = $1 AND tenant_id = $2
	`,
      [dealId, tenantId],
    );
    const row = rows[0];
    if (!row) return null;
    return {
      id: row.id,
      branchId: row.branch_id,
      clientId: row.client_id,
      title: row.title,
      projectId: row.project_id,
    };
  }

  async findApprovedQuote(
    dealId: string,
    tenantId: string,
  ): Promise<ApprovedQuote | null> {
    const quote = (
      await this.db.query<{ id: string; currency: string; total: number }>(
        `
		SELECT id, currency, total FROM crm_quotes
		WHERE deal_id = $1 AND tenant_id = $2 AND status = 'approved'
		LIMIT 1
	`,
        [dealId, tenantId],
      )
    ).rows[0];
    if (!quote) return null;

    const { rows } = await this.db.query<{
      id: string;
      position: number;
      category: string;
      description: string;
      unit: string;
      quantity: number;
      unit_price: number;
      total_price: number;
    }>(
      `
		SELECT id, position, category, description, unit, quantity, unit_price, total_price
		FROM crm_quote_items WHERE quote_id = $1 ORDER BY position ASC
	`,
      [quote.id],
    );
    const items: ApprovedQuoteItem[] = rows.map((it) => ({
      id: it.id,
      position: it.position,
      category: it.category,
      description: it.description,
      unit: it.unit,
      quantity: it.quantity,
      unitPrice: it.unit_price,
      totalPrice: it.total_price,
    }));
    return { currency: quote.currency, total: quote.total, items };
  }

  /** Con `onlyUserId` devuelve solo las obras asignadas a ese usuario. */
  async listProjects(tenantId: string, onlyUserId?: string): Promise<ProjectResponse[]> {
    const { rows } = await this.db.query<ProjectRow>(
      `
		SELECT ${PROJECT_COLUMNS}
		FROM projects
		WHERE tenant_id = $1
		  AND ($2::uuid IS NULL OR id IN (SELECT project_id FROM project_members WHERE user_id = $2 AND tenant_id = $1))
		ORDER BY created_at DESC
	`,
      [tenantId, onlyUserId ?? null],
    );
    // Igual que el Go: el SELECT no trae budget_id; budgetItemsCount queda en 0.
    return rows.map((row) => toProjectResponse(row, 0));
  }

  /**
   * Alta directa de obra en una transacción. Si llega `budgetId` y existe el presupuesto del tenant,
   * hereda cliente y capítulos. Un presupuesto inexistente no falla aquí: la FK de projects.budget_id
   * da 23503, que no se mapea (500), como en Go.
   */
  async createDirectProject(
    tenantId: string,
    input: CreateDirectProjectInput,
  ): Promise<ProjectResponse> {
    return this.db.transaction(async (tx) => {
      let code = input.code?.trim().toUpperCase() ?? '';
      if (code === '') {
        const sequence = (
          await tx.query<{ project_number: number }>(
            `
              INSERT INTO tenant_project_sequences (tenant_id, next_number)
              VALUES ($1, 2)
              ON CONFLICT (tenant_id) DO UPDATE
              SET next_number = tenant_project_sequences.next_number + 1
              RETURNING next_number - 1 AS project_number
            `,
            [tenantId],
          )
        ).rows[0];
        code = `P${String(sequence.project_number).padStart(7, '0')}`;
      }
      const status =
        input.status && input.status.trim() !== ''
          ? input.status.trim()
          : 'active';
      const currency =
        input.currency && input.currency.trim() !== ''
          ? input.currency.trim().toUpperCase()
          : 'COP';
      let initialBudget = input.initialBudget ?? 0;
      let clientName = input.clientName;
      let seeded: ChapterSeed[] = [];

      if (input.budgetId) {
        const budget = (
          await tx.query<{ chapters: unknown; client_name: string }>(
            `
				SELECT chapters, client_name FROM budgets WHERE id = $1 AND tenant_id = $2
			`,
            [input.budgetId, tenantId],
          )
        ).rows[0];
        if (budget) {
          seeded = parseChapters(budget.chapters);
          if (clientName.trim() === '') clientName = budget.client_name;
          if (initialBudget === 0) {
            let total = 0;
            for (const chapter of seeded) total += chapterBaseCost(chapter);
            initialBudget = Math.trunc(total);
          }
        }
      }

      let row: ProjectRow;
      try {
        row = (
          await tx.query<ProjectRow>(
            `
			INSERT INTO projects (tenant_id, budget_id, code, name, address, client_name, status, currency, initial_budget)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
			RETURNING ${PROJECT_COLUMNS}
		`,
            [
              tenantId,
              input.budgetId,
              code,
              input.name,
              input.address,
              clientName,
              status,
              currency,
              initialBudget,
            ],
          )
        ).rows[0] as ProjectRow;
       } catch (err) {
         if (isUniqueViolation(err)) {
           if (
             typeof err === 'object' &&
             err !== null &&
             'constraint' in err &&
             err.constraint === 'projects_tenant_budget_unique'
           ) {
             throw new ApiError(
               409,
               'BUDGET_ALREADY_HAS_PROJECT',
               'El presupuesto ya está vinculado a un proyecto',
             );
           }
           throw DUPLICATE_CODE();
         }
         throw err;
       }
 
       for (const [idx, chapter] of seeded.entries()) {
        const orderIdx = chapter.orderIndex || chapter.orderSnake || idx + 1;
        await tx.query(
          `
				INSERT INTO project_costing_chapters (tenant_id, project_id, order_index, name, base_cost)
				VALUES ($1, $2, $3, $4, $5)
			`,
          [tenantId, row.id, orderIdx, chapter.name, chapterBaseCost(chapter)],
        );
      }

      return toProjectResponse(row, 0);
    });
  }

  async findProjectById(
    id: string,
    tenantId: string,
  ): Promise<ProjectWithBudget | null> {
    const row = (
      await this.db.query<ProjectRow>(
        `
		SELECT ${PROJECT_COLUMNS}
		FROM projects WHERE id = $1 AND tenant_id = $2
	`,
        [id, tenantId],
      )
    ).rows[0];
    if (!row) return null;

    const { rows } = await this.db.query<BudgetItemRow>(
      `
		SELECT id, position, category, description, unit, quantity, unit_price, total_price
		FROM project_budget_items WHERE project_id = $1 ORDER BY position ASC
	`,
      [id],
    );
    const budgetItems = rows.map(toBudgetItem);
    return {
      project: toProjectResponse(row, budgetItems.length),
      budgetItems,
    };
  }

  /**
   * Conversión trato -> obra en una transacción: inserta el proyecto, copia las partidas aprobadas
   * y marca el trato como `won` con su projectId. Igual que el Go, no usa FOR UPDATE.
   */
  async createProjectFromDeal(
    tenantId: string,
    dealId: string,
    values: CreateProjectFromDealValues,
    items: ApprovedQuoteItem[],
  ): Promise<ProjectWithBudget> {
    return this.db.transaction(async (tx) => {
      let row: ProjectRow;
      try {
        row = (
          await tx.query<ProjectRow>(
            `
			INSERT INTO projects (tenant_id, branch_id, client_id, deal_id, code, name, status, currency, initial_budget, start_date, estimated_end_date)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
			RETURNING ${PROJECT_COLUMNS}
		`,
            [
              tenantId,
              values.branchId,
              values.clientId,
              dealId,
              values.code,
              values.name,
              values.status,
              values.currency,
              values.initialBudget,
              values.startDate,
              values.estimatedEndDate,
            ],
          )
        ).rows[0] as ProjectRow;
      } catch (err) {
        if (isUniqueViolation(err)) throw DUPLICATE_CODE();
        throw err;
      }

      const budgetItems: BudgetItemResponse[] = [];
      for (const it of items) {
        const inserted = (
          await tx.query<BudgetItemRow>(
            `
				INSERT INTO project_budget_items (project_id, source_quote_item_id, position, category, description, unit, quantity, unit_price, total_price)
				VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
				RETURNING id, position, category, description, unit, quantity, unit_price, total_price
			`,
            [
              row.id,
              it.id,
              it.position,
              it.category,
              it.description,
              it.unit,
              it.quantity,
              it.unitPrice,
              it.totalPrice,
            ],
          )
        ).rows[0] as BudgetItemRow;
        budgetItems.push(toBudgetItem(inserted));
      }

      await tx.query(
        `
			UPDATE crm_deals SET project_id = $1, stage = 'won', updated_at = $2
			WHERE id = $3 AND tenant_id = $4
		`,
        [row.id, new Date(), dealId, tenantId],
      );

      return {
        project: toProjectResponse(row, budgetItems.length),
        budgetItems,
      };
    });
  }

  async listTeam(tenantId: string, projectId: string): Promise<{ userId: string; name: string; email: string; area: string | null }[]> {
    const { rows } = await this.db.query<{ user_id: string; name: string; email: string; area: string | null }>(
      `SELECT pm.user_id, u.name, u.email, m.area
       FROM project_members pm
       JOIN users u ON u.id = pm.user_id
       LEFT JOIN memberships m ON m.user_id = pm.user_id AND m.tenant_id = pm.tenant_id
       WHERE pm.project_id = $1 AND pm.tenant_id = $2
       ORDER BY u.name`,
      [projectId, tenantId],
    );
    return rows.map((r) => ({ userId: r.user_id, name: r.name, email: r.email, area: r.area }));
  }

  /** Reemplaza el equipo. Ignora ids que no son miembros activos del tenant (devuelve los aceptados). */
  async replaceTeam(tenantId: string, projectId: string, userIds: string[]): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.query('DELETE FROM project_members WHERE project_id = $1 AND tenant_id = $2', [projectId, tenantId]);
      if (userIds.length === 0) return;
      await tx.query(
        `INSERT INTO project_members (project_id, user_id, tenant_id)
         SELECT $1, m.user_id, $2 FROM memberships m WHERE m.tenant_id = $2 AND m.user_id = ANY($3::uuid[])
         ON CONFLICT DO NOTHING`,
        [projectId, tenantId, userIds],
      );
    });
  }

  async addMember(tenantId: string, projectId: string, userId: string): Promise<void> {
    await this.db.query(
      'INSERT INTO project_members (project_id, user_id, tenant_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
      [projectId, userId, tenantId],
    );
  }

  async listPayments(tenantId: string, projectId: string) {
    const { rows } = await this.db.query<{ id: string; amount: string; method: string; paid_on: string }>(
      `SELECT id, amount, method, to_char(paid_on, 'YYYY-MM-DD') AS paid_on
       FROM project_payments WHERE project_id = $1 AND tenant_id = $2 ORDER BY paid_on, created_at`,
      [projectId, tenantId],
    );
    return rows.map((r) => ({ id: r.id, amount: Number(r.amount), method: r.method, date: r.paid_on }));
  }

  async addPayment(tenantId: string, projectId: string, userId: string, p: { amount: number; method: string; date?: string }) {
    const { rows } = await this.db.query<{ id: string; amount: string; method: string; paid_on: string }>(
      `INSERT INTO project_payments (tenant_id, project_id, amount, method, paid_on, created_by)
       SELECT $1, id, $3, $4, COALESCE($5::date, CURRENT_DATE), $6 FROM projects WHERE id = $2 AND tenant_id = $1
       RETURNING id, amount, method, to_char(paid_on, 'YYYY-MM-DD') AS paid_on`,
      [tenantId, projectId, p.amount, p.method, p.date ?? null, userId],
    );
    const r = rows[0];
    return r ? { id: r.id, amount: Number(r.amount), method: r.method, date: r.paid_on } : null;
  }

  async deletePayment(tenantId: string, projectId: string, paymentId: string): Promise<boolean> {
    const res = await this.db.query('DELETE FROM project_payments WHERE id = $1 AND project_id = $2 AND tenant_id = $3', [
      paymentId,
      projectId,
      tenantId,
    ]);
    return (res.rowCount ?? 0) > 0;
  }
}
