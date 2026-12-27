import type { ProjectStatus } from './lifecycle.js';
import { Injectable } from '@nestjs/common';
import { ApiError } from '../common/http/api-error.js';
import { isoUtc, isUniqueViolation } from '../common/http/helpers.js';
import { DatabaseService } from '../database/database.service.js';
import { contractTotalFromBudget } from '../payments/payments.business.js';
import type { PaymentsBudgetRow } from '../payments/payments.types.js';
import type {
  ApprovedQuote,
  ApprovedQuoteItem,
  BudgetItemResponse,
  CreateDirectProjectInput,
  UpdateProjectInput,
  DealRecord,
  ProjectResponse,
  ProjectRow,
} from './projects.types.js';

/** Columnas de `projects` en el mismo orden que el Go (SELECT y RETURNING). */
const PROJECT_COLUMNS = `id, COALESCE(branch_id::text, ''), COALESCE(client_id::text, ''), deal_id, budget_id, code, name, address, client_name, COALESCE(client_phone, '') AS client_phone, COALESCE(department, '') AS department, COALESCE(city, '') AS city, COALESCE(project_type, '') AS project_type, assigned_user_id, COALESCE(notes, '') AS notes, COALESCE(initial_spaces, '[]'::jsonb) AS initial_spaces, status, currency, initial_budget, start_date, estimated_end_date, created_at`;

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

/** Personal de campo asignado: quien ve todas las obras (p. ej. el propietario que la creó) no cuenta. */
const TEAM_COUNT_COLUMN = `(SELECT COUNT(*)::int FROM project_members pm
  JOIN memberships m ON m.user_id = pm.user_id AND m.tenant_id = pm.tenant_id
  WHERE pm.project_id = projects.id AND pm.tenant_id = projects.tenant_id
    AND NOT EXISTS (SELECT 1 FROM role_permissions rp
                    WHERE rp.role_id = m.role_id AND rp.permission_key = 'projects.view_all')) AS team_count`;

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
    clientPhone: row.client_phone ?? '',
    department: row.department ?? '',
    city: row.city ?? '',
    projectType: row.project_type ?? '',
    assignedUserId: row.assigned_user_id ?? null,
    notes: row.notes ?? '',
    initialSpaces: Array.isArray(row.initial_spaces) ? row.initial_spaces : [],
    status: row.status,
    currency: row.currency,
    initialBudget: row.initial_budget,
    contractValue: 0,
    hasContract: false,
    ...(row.team_count !== undefined ? { teamCount: Number(row.team_count) } : {}),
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

  /** Completa contractValue con el valor de venta del presupuesto aprobado de cada obra. */
  async withContractValues(tenantId: string, projects: ProjectResponse[]): Promise<ProjectResponse[]> {
    const ids = [...new Set(projects.flatMap((p) => (p.budgetId ? [p.budgetId] : [])))];
    if (ids.length === 0) return projects;
    const { rows } = await this.db.query<PaymentsBudgetRow & { id: string }>(
      `SELECT id, status, tax_scheme, admin_percentage, contingency_percentage, utility_percentage, vat_percentage,
              chapters, payment_agreements, signature
       FROM budgets WHERE tenant_id = $1 AND id = ANY($2::uuid[]) AND status IN ('approved', 'frozen')`,
      [tenantId, ids],
    );
    const totals = new Map(rows.map((row) => [row.id, contractTotalFromBudget(row).total]));
    return projects.map((p) => ({
      ...p,
      contractValue: (p.budgetId && totals.get(p.budgetId)) || 0,
      hasContract: Boolean(p.budgetId && totals.has(p.budgetId)),
    }));
  }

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
		SELECT ${PROJECT_COLUMNS}, ${TEAM_COUNT_COLUMN}
		FROM projects
		WHERE tenant_id = $1
		  AND ($2::uuid IS NULL OR id IN (SELECT project_id FROM project_members WHERE user_id = $2 AND tenant_id = $1))
		ORDER BY created_at DESC
	`,
      [tenantId, onlyUserId ?? null],
    );
    // Igual que el Go: el SELECT no trae budget_id; budgetItemsCount queda en 0.
    return this.withContractValues(tenantId, rows.map((row) => toProjectResponse(row, 0)));
  }

  async hasApprovedBudget(tenantId: string, projectId: string): Promise<boolean> {
    const { rows } = await this.db.query(
      `SELECT 1 FROM projects p
       JOIN budgets b ON b.id = p.budget_id AND b.tenant_id = p.tenant_id
       WHERE p.id = $1 AND p.tenant_id = $2 AND b.status IN ('approved', 'frozen')`,
      [projectId, tenantId],
    );
    return rows.length > 0;
  }

  /**
   * Alta directa de obra en una transacción. Con `budgetId`, el presupuesto debe ser del tenant y estar
   * aprobado; la obra hereda cliente, capítulos y costo directo (se ignora el initialBudget recibido).
   */
  async createDirectProject(
    tenantId: string,
    input: CreateDirectProjectInput,
  ): Promise<ProjectResponse> {
    const created = await this.db.transaction(async (tx) => {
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
      // Nace aprobada si viene de un presupuesto firmado; a mano, en estudio. Lo que envíe el cliente no cuenta.
      const status: ProjectStatus = input.budgetId ? 'approved' : 'study';
      const currency =
        input.currency && input.currency.trim() !== ''
          ? input.currency.trim().toUpperCase()
          : 'COP';
      let initialBudget = input.initialBudget ?? 0;
      let clientName = input.clientName;
      let seeded: ChapterSeed[] = [];

      if (input.budgetId) {
        const budget = (
          await tx.query<{ chapters: unknown; client_name: string; status: string }>(
            `
				SELECT chapters, client_name, status FROM budgets WHERE id = $1 AND tenant_id = $2
			`,
            [input.budgetId, tenantId],
          )
        ).rows[0];
        if (!budget) {
          throw new ApiError(404, 'NOT_FOUND', 'El presupuesto no existe');
        }
        if (budget.status !== 'approved' && budget.status !== 'frozen') {
          throw new ApiError(
            409,
            'BUDGET_NOT_APPROVED',
            'Solo se puede crear la obra a partir de un presupuesto aprobado y firmado',
          );
        }
        seeded = parseChapters(budget.chapters);
        if (clientName.trim() === '') clientName = budget.client_name;
        let total = 0;
        for (const chapter of seeded) total += chapterBaseCost(chapter);
        initialBudget = Math.trunc(total);
      }

      let branchId: string | null = null;
      let clientId: string | null = null;
      if (input.dealId) {
        const dealRow = (
          await tx.query<{
            id: string;
            branch_id: string | null;
            client_id: string | null;
            project_id: string | null;
          }>(
            `
              SELECT id, branch_id, client_id, project_id
              FROM crm_deals
              WHERE id = $1 AND tenant_id = $2
              FOR UPDATE
            `,
            [input.dealId, tenantId],
          )
        ).rows[0];
        if (!dealRow) {
          throw new ApiError(404, 'NOT_FOUND', 'El trato asociado no existe');
        }
        const existingForDeal = (
          await tx.query<{ id: string }>(
            `SELECT id FROM projects WHERE tenant_id = $1 AND deal_id = $2 LIMIT 1`,
            [tenantId, input.dealId],
          )
        ).rows[0];
        if (dealRow.project_id || existingForDeal) {
          throw new ApiError(
            409,
            'DEAL_ALREADY_HAS_PROJECT',
            'El prospecto ya tiene un proyecto principal asociado',
          );
        }
        branchId = dealRow.branch_id;
        clientId = dealRow.client_id;
      }

      let row: ProjectRow;
      try {
        row = (
          await tx.query<ProjectRow>(
            `
			INSERT INTO projects (
        tenant_id, branch_id, client_id, deal_id, budget_id, code, name, address,
        client_name, client_phone, department, city, project_type, assigned_user_id,
        notes, initial_spaces, status, currency, initial_budget, estimated_end_date
      )
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16::jsonb, $17, $18, $19, $20)
			RETURNING ${PROJECT_COLUMNS}
		`,
            [
              tenantId,
              branchId,
              clientId,
              input.dealId,
              input.budgetId,
              code,
              input.name,
              input.address,
              clientName,
              input.clientPhone,
              input.department,
              input.city,
              input.projectType,
              input.assignedUserId,
              input.notes,
              JSON.stringify(input.initialSpaces),
              status,
              currency,
              initialBudget,
              input.estimatedEndDate,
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

      if (input.dealId) {
        await tx.query(
          `UPDATE crm_deals SET project_id = $1, updated_at = NOW() WHERE id = $2 AND tenant_id = $3`,
          [row.id, input.dealId, tenantId],
        );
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
    return this.withContractValue(tenantId, created);
  }

  private async withContractValue(tenantId: string, project: ProjectResponse): Promise<ProjectResponse> {
    return (await this.withContractValues(tenantId, [project]))[0];
  }

  async updateProject(
    tenantId: string,
    id: string,
    input: UpdateProjectInput,
  ): Promise<ProjectResponse | null> {
    const sets: string[] = [];
    const args: unknown[] = [];

    const push = (column: string, value: unknown) => {
      args.push(value);
      sets.push(`${column} = $${args.length}`);
    };

    if (input.clientId !== undefined) push('client_id', input.clientId);
    if (input.name !== undefined) push('name', input.name);
    if (input.address !== undefined) push('address', input.address);
    if (input.clientName !== undefined) push('client_name', input.clientName);
    if (input.clientPhone !== undefined) push('client_phone', input.clientPhone);
    if (input.department !== undefined) push('department', input.department);
    if (input.city !== undefined) push('city', input.city);
    if (input.projectType !== undefined) push('project_type', input.projectType);
    if (input.assignedUserId !== undefined) push('assigned_user_id', input.assignedUserId);
    if (input.initialBudget !== undefined) push('initial_budget', input.initialBudget);
    if (input.estimatedEndDate !== undefined) push('estimated_end_date', input.estimatedEndDate);
    if (input.notes !== undefined) push('notes', input.notes);

    if (sets.length === 0) {
      const existing = await this.findProjectById(id, tenantId);
      return existing ? existing.project : null;
    }

    args.push(id, tenantId);
    const { rows } = await this.db.query<ProjectRow>(
      `
        UPDATE projects
        SET ${sets.join(', ')}
        WHERE id = $${args.length - 1} AND tenant_id = $${args.length}
        RETURNING ${PROJECT_COLUMNS}
      `,
      args,
    );
    return rows[0] ? this.withContractValue(tenantId, toProjectResponse(rows[0], 0)) : null;
  }

  async deleteProject(tenantId: string, id: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const exists = (
        await tx.query<{ id: string }>(
          `SELECT id FROM projects WHERE id = $1 AND tenant_id = $2 FOR UPDATE`,
          [id, tenantId],
        )
      ).rows[0];
      if (!exists) {
        throw new ApiError(404, 'NOT_FOUND', 'El proyecto no existe');
      }

      const expensesCount = Number(
        (
          await tx.query<{ count: string }>(
            `SELECT COUNT(*)::text AS count FROM project_expenses WHERE project_id = $1 AND tenant_id = $2`,
            [id, tenantId],
          )
        ).rows[0]?.count ?? '0',
      );
      const changeOrdersCount = Number(
        (
          await tx.query<{ count: string }>(
            `SELECT COUNT(*)::text AS count FROM project_change_orders WHERE project_id = $1 AND tenant_id = $2`,
            [id, tenantId],
          )
        ).rows[0]?.count ?? '0',
      );
      const paymentsCount = Number(
        (
          await tx.query<{ count: string }>(
            `SELECT COUNT(*)::text AS count FROM project_payments WHERE project_id = $1 AND tenant_id = $2`,
            [id, tenantId],
          )
        ).rows[0]?.count ?? '0',
      );

      if (expensesCount > 0 || changeOrdersCount > 0 || paymentsCount > 0) {
        throw new ApiError(
          409,
          'PROJECT_HAS_FINANCIAL_RECORDS',
          'No se puede eliminar un proyecto con gastos, órdenes de cambio o pagos registrados. Puedes pausarlo en su lugar.',
        );
      }

      await tx.query(
        `UPDATE crm_deals SET project_id = NULL, updated_at = NOW() WHERE project_id = $1 AND tenant_id = $2`,
        [id, tenantId],
      );
      await tx.query(
        `UPDATE design_projects SET project_id = NULL, updated_at = NOW() WHERE project_id = $1 AND tenant_id = $2`,
        [id, tenantId],
      );
      await tx.query(`DELETE FROM projects WHERE id = $1 AND tenant_id = $2`, [
        id,
        tenantId,
      ]);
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
      project: await this.withContractValue(tenantId, toProjectResponse(row, budgetItems.length)),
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
  async replaceTeam(tenantId: string, projectId: string, userIds: string[]): Promise<string[]> {
    return this.db.transaction(async (tx) => {
      // Bloquea la obra: dos guardados simultáneos no avisan dos veces a la misma persona.
      await tx.query('SELECT id FROM projects WHERE id = $1 AND tenant_id = $2 FOR UPDATE', [projectId, tenantId]);
      const before = await tx.query<{ user_id: string }>(
        'SELECT user_id FROM project_members WHERE project_id = $1 AND tenant_id = $2',
        [projectId, tenantId],
      );
      await tx.query('DELETE FROM project_members WHERE project_id = $1 AND tenant_id = $2', [projectId, tenantId]);
      if (userIds.length === 0) return [];
      const added = await tx.query<{ user_id: string }>(
        `INSERT INTO project_members (project_id, user_id, tenant_id)
         SELECT $1, m.user_id, $2 FROM memberships m WHERE m.tenant_id = $2 AND m.user_id = ANY($3::uuid[])
         ON CONFLICT DO NOTHING RETURNING user_id`,
        [projectId, tenantId, userIds],
      );
      const previous = new Set(before.rows.map((row) => row.user_id));
      return added.rows.map((row) => row.user_id).filter((id) => !previous.has(id));
    });
  }

  async addMember(tenantId: string, projectId: string, userId: string): Promise<void> {
    await this.db.query(
      'INSERT INTO project_members (project_id, user_id, tenant_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
      [projectId, userId, tenantId],
    );
  }

}
