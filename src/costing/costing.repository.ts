import { Optional } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { StoredFileRow } from '../storage/file-store.service.js';
import { FileStore } from '../storage/file-store.service.js';
import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service.js';
import { isoUtc } from '../common/http/helpers.js';
import type {
  ChangeOrder,
  CostingChapter,
  CreateChangeOrderInput,
  CreateChapterInput,
  CreateExpenseInput,
  Expense,
  ExpenseReceipt,
  ExpenseReceiptFile,
} from './costing.types.js';

interface ChapterRow {
  id: string;
  name: string;
  order_index: number;
  base_cost: number;
}

interface ExpenseRow {
  id: string;
  project_id: string;
  chapter_id: string | null;
  budget_item_id: string | null;
  concept: string;
  category: string;
  registered_by: string;
  amount: number;
  quantity: number;
  unit: string;
  unit_price: number;
  tax_percentage: number;
  receipt_url: string;
  supplier_id: string | null;
  vendor: string;
  expense_date: string;
  notes: string | null;
  created_at: string;
}

interface ChangeOrderRow {
  id: string;
  project_id: string;
  chapter_id: string | null;
  title: string;
  description: string;
  cost_amount: number;
  sale_amount: number;
  status: string;
  requested_by: string;
  approved_at: string | null;
  client_signature: string | null;
  created_at: string;
}

const EXPENSE_COLUMNS = `id, project_id, chapter_id, budget_item_id, concept, category, registered_by, amount, quantity, unit, unit_price, tax_percentage, receipt_url, supplier_id, vendor, expense_date, notes, created_at`;
const CHANGE_ORDER_COLUMNS = `id, project_id, chapter_id, title, description, cost_amount, sale_amount, status, requested_by, approved_at, client_signature, created_at`;

function toChapter(row: ChapterRow): CostingChapter {
  return {
    id: row.id,
    name: row.name,
    orderIndex: row.order_index,
    baseCost: row.base_cost,
    changeOrdersCost: 0,
    currentBudget: 0,
    actualSpent: 0,
    variance: 0,
    utilizationPct: 0,
    status: '',
  };
}

function toExpense(row: ExpenseRow): Expense {
  return {
    id: row.id,
    projectId: row.project_id,
    chapterId: row.chapter_id,
    ...(row.budget_item_id ? { budgetItemId: row.budget_item_id } : {}),
    concept: row.concept,
    category: row.category,
    registeredBy: row.registered_by,
    amount: row.amount,
    quantity: row.quantity,
    unit: row.unit,
    unitPrice: row.unit_price,
    taxPercentage: row.tax_percentage,
    receiptUrl: row.receipt_url,
    ...(row.supplier_id ? { supplierId: row.supplier_id } : {}),
    vendor: row.vendor,
    date: row.expense_date,
    ...(row.notes !== null ? { notes: row.notes } : {}),
    createdAt: isoUtc(row.created_at),
  };
}

function toChangeOrder(row: ChangeOrderRow): ChangeOrder {
  return {
    id: row.id,
    projectId: row.project_id,
    chapterId: row.chapter_id,
    title: row.title,
    description: row.description,
    costAmount: row.cost_amount,
    saleAmount: row.sale_amount,
    status: row.status,
    requestedBy: row.requested_by,
    ...(row.approved_at !== null
      ? { approvedAt: isoUtc(row.approved_at) }
      : {}),
    ...(row.client_signature !== null
      ? { clientSignature: row.client_signature }
      : {}),
    createdAt: isoUtc(row.created_at),
  };
}

/** SQL de costing. Las consultas filtran siempre por tenant_id (404 para recursos ajenos). */
@Injectable()
export class CostingRepository {
  constructor(
    private readonly db: DatabaseService,
    @Optional() private readonly files?: FileStore,
  ) {}

  async projectExists(tenantId: string, projectId: string): Promise<boolean> {
    const { rows } = await this.db.query<{ found: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM projects WHERE id = $1 AND tenant_id = $2) AS found`,
      [projectId, tenantId],
    );
    return rows[0].found;
  }

  async chapterExists(
    tenantId: string,
    projectId: string,
    chapterId: string,
  ): Promise<boolean> {
    const { rows } = await this.db.query<{ found: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM project_costing_chapters WHERE id = $1 AND project_id = $2 AND tenant_id = $3) AS found`,
      [chapterId, projectId, tenantId],
    );
    return rows[0].found;
  }

  /** Busca una partida del presupuesto vinculado al proyecto y devuelve el nombre de su capítulo. */
  async findBudgetItemChapterName(
    tenantId: string,
    projectId: string,
    budgetItemId: string,
  ): Promise<string | null> {
    const { rows } = await this.db.query<{ chapters: unknown }>(
      `
			SELECT b.chapters AS chapters
			FROM projects p
			JOIN budgets b ON b.id = p.budget_id AND b.tenant_id = p.tenant_id
			WHERE p.id = $1 AND p.tenant_id = $2
			LIMIT 1
		`,
      [projectId, tenantId],
    );
    const chapters = rows[0]?.chapters;
    if (!Array.isArray(chapters)) return null;
    for (const chapter of chapters) {
      if (!chapter || typeof chapter !== 'object') continue;
      const record = chapter as Record<string, unknown>;
      const items = Array.isArray(record.items) ? record.items : [];
      for (const item of items) {
        if (!item || typeof item !== 'object') continue;
        if ((item as Record<string, unknown>).id === budgetItemId) {
          return typeof record.name === 'string' ? record.name : '';
        }
      }
    }
    return null;
  }

  async findCostingChapterIdByName(
    tenantId: string,
    projectId: string,
    name: string,
  ): Promise<string | null> {
    const { rows } = await this.db.query<{ id: string }>(
      `
			SELECT id FROM project_costing_chapters
			WHERE tenant_id = $1 AND project_id = $2 AND name = $3
			ORDER BY order_index ASC, created_at ASC
			LIMIT 1
		`,
      [tenantId, projectId, name],
    );
    return rows[0]?.id ?? null;
  }

  async listChapters(
    tenantId: string,
    projectId: string,
  ): Promise<CostingChapter[]> {
    const { rows } = await this.db.query<ChapterRow>(
      `
			SELECT id, name, order_index, base_cost
			FROM project_costing_chapters
			WHERE tenant_id = $1 AND project_id = $2
			ORDER BY order_index ASC, created_at ASC
		`,
      [tenantId, projectId],
    );
    return rows.map(toChapter);
  }

  async listExpenses(tenantId: string, projectId: string): Promise<Expense[]> {
    const { rows } = await this.db.query<ExpenseRow>(
      `
			SELECT ${EXPENSE_COLUMNS}
			FROM project_expenses
			WHERE tenant_id = $1 AND project_id = $2
			ORDER BY created_at DESC
		`,
      [tenantId, projectId],
    );
    return rows.map(toExpense);
  }

  async listChangeOrders(
    tenantId: string,
    projectId: string,
  ): Promise<ChangeOrder[]> {
    const { rows } = await this.db.query<ChangeOrderRow>(
      `
			SELECT ${CHANGE_ORDER_COLUMNS}
			FROM project_change_orders
			WHERE tenant_id = $1 AND project_id = $2
			ORDER BY created_at DESC
		`,
      [tenantId, projectId],
    );
    return rows.map(toChangeOrder);
  }

  async createChapter(
    tenantId: string,
    projectId: string,
    input: CreateChapterInput,
  ): Promise<CostingChapter> {
    let orderIndex = input.orderIndex;
    if (orderIndex === null) {
      const { rows } = await this.db.query<{ next: number }>(
        `SELECT COALESCE(MAX(order_index), 0) + 1 AS next FROM project_costing_chapters WHERE tenant_id = $1 AND project_id = $2`,
        [tenantId, projectId],
      );
      orderIndex = rows[0].next;
    }

    const { rows } = await this.db.query<ChapterRow>(
      `
			INSERT INTO project_costing_chapters (tenant_id, project_id, order_index, name, base_cost)
			VALUES ($1, $2, $3, $4, $5)
			RETURNING id, name, order_index, base_cost
		`,
      [tenantId, projectId, orderIndex, input.name, input.baseCost],
    );
    const chapter = toChapter(rows[0]);
    // Igual que en Go: sin gastos ni órdenes aún, el presupuesto actual es el base.
    chapter.currentBudget = chapter.baseCost;
    chapter.variance = chapter.baseCost;
    chapter.status = 'normal';
    return chapter;
  }

  async createExpense(
    tenantId: string,
    projectId: string,
    userId: string,
    input: CreateExpenseInput,
  ): Promise<Expense> {
    const { rows } = await this.db.query<ExpenseRow>(
      `
			INSERT INTO project_expenses (tenant_id, project_id, chapter_id, concept, category, registered_by, amount, receipt_url, vendor, expense_date, notes, created_by, supplier_id, budget_item_id, quantity, unit, unit_price, tax_percentage)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12,
				(SELECT id FROM suppliers WHERE id = $13::uuid AND tenant_id = $1), $14, $15, $16, $17, $18)
			RETURNING ${EXPENSE_COLUMNS}
		`,
      [
        tenantId,
        projectId,
        input.chapterId,
        input.concept,
        input.category,
        input.registeredBy,
        input.amount,
        input.receiptUrl,
        input.vendor,
        input.date,
        input.notes,
        userId || null,
        input.supplierId || null,
        input.budgetItemId || null,
        input.quantity ?? 1,
        input.unit ?? 'un',
        input.unitPrice ?? 0,
        input.taxPercentage ?? 0,
      ],
    );
    return toExpense(rows[0]);
  }

  async updateExpense(
    tenantId: string,
    projectId: string,
    expenseId: string,
    input: CreateExpenseInput,
  ): Promise<Expense | null> {
    const { rows } = await this.db.query<ExpenseRow>(
      `
			UPDATE project_expenses
			SET chapter_id = $4, concept = $5, category = $6, amount = $7,
			    receipt_url = $8, vendor = $9, expense_date = $10, notes = $11,
			    supplier_id = (SELECT id FROM suppliers WHERE id = $12::uuid AND tenant_id = $3),
			    budget_item_id = $13, quantity = $14, unit = $15, unit_price = $16, tax_percentage = $17
			WHERE id = $1 AND project_id = $2 AND tenant_id = $3
			RETURNING ${EXPENSE_COLUMNS}
		`,
      [
        expenseId,
        projectId,
        tenantId,
        input.chapterId,
        input.concept,
        input.category,
        input.amount,
        input.receiptUrl,
        input.vendor,
        input.date,
        input.notes,
        input.supplierId || null,
        input.budgetItemId || null,
        input.quantity ?? 1,
        input.unit ?? 'un',
        input.unitPrice ?? 0,
        input.taxPercentage ?? 0,
      ],
    );
    return rows[0] ? toExpense(rows[0]) : null;
  }

  async deleteExpense(
    tenantId: string,
    projectId: string,
    expenseId: string,
  ): Promise<boolean> {
    const result = await this.db.query(
      `
			DELETE FROM project_expenses
			WHERE id = $1 AND project_id = $2 AND tenant_id = $3
		`,
      [expenseId, projectId, tenantId],
    );
    return (result.rowCount ?? 0) > 0;
  }

  async createExpenseReceipt(
    tenantId: string,
    projectId: string,
    userId: string,
    contentType: string,
    data: Buffer,
  ): Promise<ExpenseReceipt> {
    const key = this.files ? `${tenantId}/receipts/${projectId}/${randomUUID()}` : null;
    if (key) await this.files?.save(key, data, contentType);
    const { rows } = await this.db.query<{
      id: string;
      content_type: string;
      file_size: number;
      created_at: string;
    }>(
      `
			INSERT INTO project_expense_receipts (tenant_id, project_id, content_type, file_size, image_data, storage_key, created_by, created_at)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
			RETURNING id, project_id, content_type, file_size, created_at
		`,
      [
        tenantId,
        projectId,
        contentType,
        data.length,
        key ? null : data,
        key,
        userId,
        new Date().toISOString(),
      ],
    );
    const row = rows[0];
    return {
      id: row.id,
      projectId,
      url: `/crm/projects/${projectId}/expense-receipts/${row.id}/file`,
      contentType: row.content_type,
      fileSize: row.file_size,
      createdAt: isoUtc(row.created_at),
    };
  }

  async findExpenseReceiptFile(
    tenantId: string,
    projectId: string,
    receiptId: string,
  ): Promise<ExpenseReceiptFile | null> {
    const { rows } = await this.db.query<StoredFileRow>(
      `
			SELECT content_type, image_data, storage_key
			FROM project_expense_receipts
			WHERE id = $1 AND project_id = $2 AND tenant_id = $3
		`,
      [receiptId, projectId, tenantId],
    );
    return this.files ? this.files.resolve(rows[0]) : rows[0] && rows[0].image_data ? { contentType: rows[0].content_type, data: rows[0].image_data } : null;
  }

  async createChangeOrder(
    tenantId: string,
    projectId: string,
    userId: string,
    input: CreateChangeOrderInput,
  ): Promise<ChangeOrder> {
    const { rows } = await this.db.query<ChangeOrderRow>(
      `
			INSERT INTO project_change_orders (tenant_id, project_id, chapter_id, title, description, cost_amount, sale_amount, status, requested_by, created_by)
			VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending_signature', $8, $9)
			RETURNING ${CHANGE_ORDER_COLUMNS}
		`,
      [
        tenantId,
        projectId,
        input.chapterId,
        input.title,
        input.description,
        input.costAmount,
        input.saleAmount,
        input.requestedBy,
        userId || null,
      ],
    );
    return toChangeOrder(rows[0]);
  }

  async updateChangeOrderStatus(
    tenantId: string,
    projectId: string,
    changeOrderId: string,
    status: string,
    signature: string | null,
  ): Promise<ChangeOrder | null> {
    const { rows } =
      status === 'approved'
        ? await this.db.query<ChangeOrderRow>(
            `
			UPDATE project_change_orders
			SET status = 'approved', approved_at = now(), client_signature = COALESCE($4, client_signature), updated_at = now()
			WHERE id = $1 AND project_id = $2 AND tenant_id = $3
			RETURNING ${CHANGE_ORDER_COLUMNS}
		`,
            [changeOrderId, projectId, tenantId, signature],
          )
        : await this.db.query<ChangeOrderRow>(
            `
			UPDATE project_change_orders
			SET status = $4, updated_at = now()
			WHERE id = $1 AND project_id = $2 AND tenant_id = $3
			RETURNING ${CHANGE_ORDER_COLUMNS}
		`,
            [changeOrderId, projectId, tenantId, status],
          );
    return rows[0] ? toChangeOrder(rows[0]) : null;
  }
}
