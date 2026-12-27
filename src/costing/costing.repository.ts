import { Optional } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { StoredFileRow } from '../storage/file-store.service.js';
import { FileStore } from '../storage/file-store.service.js';
import { cleanFileName } from './expense-receipt.js';
import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service.js';
import type { DbTx } from '../database/transaction.js';
import { expenseApproval, type ExpensePosition } from './expense-budget.js';
import { isoUtc } from '../common/http/helpers.js';
import type {
  ChangeOrder,
  CostingChapter,
  CreateChangeOrderInput,
  CreateChapterInput,
  ChangeOrderSignature,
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

/** `ownerOnly`: edita quien lo registró, sin costing.manage. */
export interface ExpenseEditor {
  userId: string;
  ownerOnly: boolean;
}

interface ExpenseRow {
  approval_status: Expense['approvalStatus'];
  review_reason: string | null;
  reviewed_by_name: string | null;
  reviewed_at: string | null;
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
  receipt_content_type: string | null;
  payment_method: string | null;
  attachments: Array<{ id: string; fileName: string | null; contentType: string; size: number }> | null;
  supplier_id: string | null;
  vendor: string;
  expense_date: string;
  notes: string | null;
  created_at: string;
}

interface ChangeOrderRow {
  rejection_comment: string | null;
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

const EXPENSE_COLUMNS = `id, project_id, chapter_id, budget_item_id, concept, category, registered_by, amount, quantity, unit, unit_price, tax_percentage, receipt_url, supplier_id, vendor, expense_date, notes, created_at, approval_status, payment_method, review_reason, reviewed_at, (SELECT u.name FROM users u WHERE u.id = project_expenses.reviewed_by) AS reviewed_by_name,
  (SELECT r.content_type FROM project_expense_receipts r
    WHERE r.tenant_id = project_expenses.tenant_id AND r.project_id = project_expenses.project_id
      AND r.id = substring(lower(project_expenses.receipt_url) from '/expense-receipts/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/file$')::uuid) AS receipt_content_type,
  (SELECT COALESCE(json_agg(json_build_object('id', r.id, 'fileName', r.file_name, 'contentType', r.content_type, 'size', r.file_size) ORDER BY a.ord), '[]'::json)
    FROM unnest(project_expenses.attachment_receipt_ids) WITH ORDINALITY AS a(id, ord)
    JOIN project_expense_receipts r ON r.id = a.id AND r.tenant_id = project_expenses.tenant_id AND r.project_id = project_expenses.project_id) AS attachments`;
const CHANGE_ORDER_COLUMNS = `id, project_id, chapter_id, title, description, cost_amount, sale_amount, status, requested_by, approved_at, client_signature, created_at, rejection_comment`;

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

const receiptFileUrl = (projectId: string, receiptId: string) =>
  `/crm/projects/${projectId}/expense-receipts/${receiptId}/file`;
/** El nombre guardado ya viene saneado; los archivos antiguos no tienen. */
const cleanStoredName = (name: string | null, contentType: string) => name ?? cleanFileName(null, contentType);

function toExpense(row: ExpenseRow): Expense {
  return {
    approvalStatus: row.approval_status,
    reviewReason: row.review_reason ?? null,
    reviewedByName: row.reviewed_by_name ?? null,
    reviewedAt: row.reviewed_at ? isoUtc(row.reviewed_at) : null,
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
    receiptContentType: row.receipt_content_type ?? null,
    paymentMethod: row.payment_method ?? null,
    attachments: (row.attachments ?? []).map((a) => ({
      url: receiptFileUrl(row.project_id, a.id),
      fileName: cleanStoredName(a.fileName, a.contentType),
      contentType: a.contentType,
      size: a.size,
    })),
    ...(row.supplier_id ? { supplierId: row.supplier_id } : {}),
    vendor: row.vendor,
    date: row.expense_date,
    ...(row.notes !== null ? { notes: row.notes } : {}),
    createdAt: isoUtc(row.created_at),
  };
}

function toChangeOrder(row: ChangeOrderRow): ChangeOrder {
  return {
    ...(row.rejection_comment ? { rejectionComment: row.rejection_comment } : {}),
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

  /** Con `createdBy`, solo los gastos que registró ese usuario. */
  async listExpenses(tenantId: string, projectId: string, createdBy?: string): Promise<Expense[]> {
    const { rows } = await this.db.query<ExpenseRow>(
      `
			SELECT ${EXPENSE_COLUMNS}
			FROM project_expenses
			WHERE tenant_id = $1 AND project_id = $2 AND ($3::uuid IS NULL OR created_by = $3)
			ORDER BY created_at DESC
		`,
      [tenantId, projectId, createdBy ?? null],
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

  async expenseReceiptExists(tenantId: string, projectId: string, receiptId: string): Promise<boolean> {
    const { rows } = await this.db.query<{ found: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM project_expense_receipts WHERE id = $1 AND project_id = $2 AND tenant_id = $3) AS found`,
      [receiptId, projectId, tenantId],
    );
    return rows[0].found;
  }

  /** Archivos guardados de un gasto; null si el gasto no existe. */
  async findExpenseFiles(
    tenantId: string,
    projectId: string,
    expenseId: string,
  ): Promise<{ receiptUrl: string; attachmentIds: string[]; paymentMethod: string | null } | null> {
    const { rows } = await this.db.query<{ receipt_url: string; attachment_receipt_ids: string[]; payment_method: string | null }>(
      `SELECT receipt_url, attachment_receipt_ids, payment_method FROM project_expenses WHERE id = $1 AND project_id = $2 AND tenant_id = $3`,
      [expenseId, projectId, tenantId],
    );
    return rows[0]
      ? { receiptUrl: rows[0].receipt_url, attachmentIds: rows[0].attachment_receipt_ids, paymentMethod: rows[0].payment_method }
      : null;
  }

  /** Capítulos del presupuesto aprobado de la obra; null si la obra no tiene presupuesto aprobado. */
  async findApprovedBudgetChapters(tenantId: string, projectId: string): Promise<unknown[] | null> {
    const { rows } = await this.db.query<{ chapters: unknown }>(
      `SELECT b.chapters AS chapters
       FROM projects p
       JOIN budgets b ON b.id = p.budget_id AND b.tenant_id = p.tenant_id
       WHERE p.id = $1 AND p.tenant_id = $2 AND b.status IN ('approved', 'frozen')`,
      [projectId, tenantId],
    );
    if (!rows[0]) return null;
    return Array.isArray(rows[0].chapters) ? rows[0].chapters : [];
  }

  async changeOrderExists(tenantId: string, projectId: string, changeOrderId: string): Promise<boolean> {
    const { rows } = await this.db.query<{ found: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM project_change_orders WHERE id = $1 AND project_id = $2 AND tenant_id = $3) AS found`,
      [changeOrderId, projectId, tenantId],
    );
    return rows[0].found;
  }

  async findExpenseByClientRequest(tenantId: string, clientRequestId: string): Promise<Expense | null> {
    const { rows } = await this.db.query<ExpenseRow>(
      `SELECT ${EXPENSE_COLUMNS} FROM project_expenses WHERE tenant_id = $1 AND client_request_id = $2`,
      [tenantId, clientRequestId],
    );
    return rows[0] ? toExpense(rows[0]) : null;
  }

  async createExpense(
    tenantId: string,
    projectId: string,
    userId: string,
    input: CreateExpenseInput,
  ): Promise<Expense> {
    return this.db.transaction((tx) => this.insertExpense(tx, tenantId, projectId, userId, input));
  }

  private async insertExpense(
    tx: DbTx,
    tenantId: string,
    projectId: string,
    userId: string,
    input: CreateExpenseInput,
  ): Promise<Expense> {
    const approval = await this.guardBudget(tx, tenantId, projectId, input, null);
    const { rows } = await tx.query<ExpenseRow>(
      `
			INSERT INTO project_expenses (tenant_id, project_id, chapter_id, concept, category, registered_by, amount, receipt_url, vendor, expense_date, notes, created_by, supplier_id, budget_item_id, quantity, unit, unit_price, tax_percentage, client_request_id, approval_status, attachment_receipt_ids, payment_method)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12,
				(SELECT id FROM suppliers WHERE id = $13::uuid AND tenant_id = $1), $14, $15, $16, $17, $18, $19, $20, $21, $22)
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
        input.clientRequestId ?? null,
        approval,
        input.attachmentIds ?? [],
        input.paymentMethod ?? null,
      ],
    );
    return toExpense(rows[0]);
  }

  /**
   * RN-002: con presupuesto aprobado, lo que excede lo presupuestado queda 'pending'. Bloquea la obra para que
   * dos gastos simultáneos no pasen ambos la comprobación.
   */
  private async guardBudget(
    tx: DbTx,
    tenantId: string,
    projectId: string,
    input: CreateExpenseInput,
    expenseId: string | null,
  ): Promise<Expense['approvalStatus']> {
    const project = await tx.query<{ approved: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM budgets b WHERE b.id = p.budget_id AND b.tenant_id = p.tenant_id
                      AND b.status IN ('approved', 'frozen')) AS approved
       FROM projects p WHERE p.id = $1 AND p.tenant_id = $2 FOR UPDATE OF p`,
      [projectId, tenantId],
    );
    if (!project.rows[0]?.approved) return 'approved';

    let previous: ExpensePosition | null = null;
    if (expenseId) {
      const current = await tx.query<{ chapter_id: string | null; amount: number; approval_status: string }>(
        'SELECT chapter_id, amount, approval_status FROM project_expenses WHERE id = $1 AND project_id = $2 AND tenant_id = $3',
        [expenseId, projectId, tenantId],
      );
      const row = current.rows[0];
      if (!row) return 'approved'; // el UPDATE responderá 404
      // Uno pendiente o rechazado no contaba: se vuelve a evaluar completo.
      if (row.approval_status !== 'pending' && row.approval_status !== 'rejected')
        previous = { chapterId: row.chapter_id, amount: Number(row.amount) };
    }

    const chapterId = input.chapterId || null;
    const totals = await tx.query<{ budget: number; spent: number }>(
      `SELECT
         COALESCE((SELECT SUM(base_cost) FROM project_costing_chapters
                   WHERE project_id = $1 AND tenant_id = $2 AND ($3::uuid IS NULL OR id = $3)),
                  -- Obra sin capítulos (creada a mano): su valor base es el tope.
                  (SELECT initial_budget FROM projects WHERE id = $1 AND tenant_id = $2 AND $3::uuid IS NULL), 0)
         + COALESCE((SELECT SUM(cost_amount) FROM project_change_orders
                     WHERE project_id = $1 AND tenant_id = $2 AND status = 'approved'
                       AND ($3::uuid IS NULL OR chapter_id = $3)), 0) AS budget,
         COALESCE((SELECT SUM(amount) FROM project_expenses
                   WHERE project_id = $1 AND tenant_id = $2 AND ($3::uuid IS NULL OR chapter_id = $3)
                     AND approval_status = 'approved' AND id IS DISTINCT FROM $4::uuid), 0) AS spent`,
      [projectId, tenantId, chapterId, expenseId],
    );
    return expenseApproval({ chapterId, amount: input.amount }, previous, {
      budget: Number(totals.rows[0].budget),
      spent: Number(totals.rows[0].spent),
    });
  }

  async updateExpense(
    tenantId: string,
    projectId: string,
    expenseId: string,
    input: CreateExpenseInput,
    editor: ExpenseEditor,
  ): Promise<Expense | null> {
    return this.db.transaction((tx) => this.applyExpenseUpdate(tx, tenantId, projectId, expenseId, input, editor));
  }

  private async applyExpenseUpdate(
    tx: DbTx,
    tenantId: string,
    projectId: string,
    expenseId: string,
    input: CreateExpenseInput,
    editor: ExpenseEditor,
  ): Promise<Expense | null> {
    const evaluated = await this.guardBudget(tx, tenantId, projectId, input, expenseId);
    const current = await tx.query<{ approval_status: string; created_by: string | null }>(
      'SELECT approval_status, created_by FROM project_expenses WHERE id = $1 AND project_id = $2 AND tenant_id = $3 FOR UPDATE',
      [expenseId, projectId, tenantId],
    );
    const before = current.rows[0];
    if (!before) return null;
    // Se comprueba con la fila bloqueada: una aprobación simultánea no se puede pisar.
    if (editor.ownerOnly && (before.created_by !== editor.userId || before.approval_status === 'approved')) return null;
    // Lo corregido por quien lo registró, o lo rechazado, siempre vuelve a revisión.
    const approval = editor.ownerOnly || before.approval_status === 'rejected' ? 'pending' : evaluated;
    if (before.approval_status === 'rejected') await this.addReview(tx, tenantId, expenseId, 'resubmitted', null, editor.userId);
    const { rows } = await tx.query<ExpenseRow>(
      `
			UPDATE project_expenses
			SET chapter_id = $4, concept = $5, category = $6, amount = $7,
			    receipt_url = $8, vendor = $9, expense_date = $10, notes = $11,
			    supplier_id = (SELECT id FROM suppliers WHERE id = $12::uuid AND tenant_id = $3),
			    budget_item_id = $13, quantity = $14, unit = $15, unit_price = $16, tax_percentage = $17,
			    approval_status = $18, attachment_receipt_ids = $19::uuid[], payment_method = $20,
			    review_reason = CASE WHEN approval_status = $18 THEN review_reason END,
			    reviewed_by = CASE WHEN approval_status = $18 THEN reviewed_by END,
			    reviewed_at = CASE WHEN approval_status = $18 THEN reviewed_at END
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
        approval,
        input.attachmentIds ?? [],
        input.paymentMethod ?? null,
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
    fileName: string,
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
			INSERT INTO project_expense_receipts (tenant_id, project_id, content_type, file_size, image_data, storage_key, created_by, created_at, file_name)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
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
        fileName,
      ],
    );
    const row = rows[0];
    return {
      id: row.id,
      projectId,
      url: receiptFileUrl(projectId, row.id),
      contentType: row.content_type,
      fileName,
      fileSize: row.file_size,
      createdAt: isoUtc(row.created_at),
    };
  }

  /** El usuario subió el comprobante o registró un gasto que lo usa. */
  async isOwnReceipt(tenantId: string, projectId: string, receiptId: string, userId: string): Promise<boolean> {
    const { rows } = await this.db.query<{ found: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM project_expense_receipts
                      WHERE id = $1 AND project_id = $2 AND tenant_id = $3 AND created_by = $4)
           OR EXISTS (SELECT 1 FROM project_expenses
                      WHERE project_id = $2 AND tenant_id = $3 AND created_by = $4
                        AND (receipt_url ILIKE '%/expense-receipts/' || $1::uuid::text || '/file%'
                             OR $1::uuid = ANY(attachment_receipt_ids))) AS found`,
      [receiptId, projectId, tenantId, userId],
    );
    return rows[0]?.found === true;
  }

  async findProjectStatus(tenantId: string, projectId: string): Promise<string | null> {
    const { rows } = await this.db.query<{ status: string }>('SELECT status FROM projects WHERE id = $1 AND tenant_id = $2', [
      projectId,
      tenantId,
    ]);
    return rows[0]?.status ?? null;
  }

  async findExpenseReceiptFile(
    tenantId: string,
    projectId: string,
    receiptId: string,
  ): Promise<ExpenseReceiptFile | null> {
    const { rows } = await this.db.query<StoredFileRow & { file_name: string | null }>(
      `
			SELECT content_type, image_data, storage_key, file_name
			FROM project_expense_receipts
			WHERE id = $1 AND project_id = $2 AND tenant_id = $3
		`,
      [receiptId, projectId, tenantId],
    );
    const file = this.files
      ? await this.files.resolve(rows[0])
      : rows[0]?.image_data
        ? { contentType: rows[0].content_type, data: rows[0].image_data }
        : null;
    return file ? { ...file, fileName: cleanStoredName(rows[0].file_name, file.contentType) } : null;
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
    signature: ChangeOrderSignature | null,
  ): Promise<ChangeOrder | null> {
    const { rows } =
      status === 'approved'
        ? await this.db.query<ChangeOrderRow>(
            `
			UPDATE project_change_orders
			SET status = 'approved', approved_at = now(), client_signature = $4, signer_name = $5, signer_id_number = $6,
			    signer_ip = $7, signer_user_agent = $8, updated_at = now()
			WHERE id = $1 AND project_id = $2 AND tenant_id = $3 AND status = 'pending_signature'
			RETURNING ${CHANGE_ORDER_COLUMNS}
		`,
            [
              changeOrderId,
              projectId,
              tenantId,
              signature?.signaturePng,
              signature?.signerName,
              signature?.signerIdNumber,
              signature?.ip,
              signature?.userAgent,
            ],
          )
        : await this.db.query<ChangeOrderRow>(
            `
			UPDATE project_change_orders
			SET status = $4, updated_at = now()
			WHERE id = $1 AND project_id = $2 AND tenant_id = $3 AND status IN ('draft', 'pending_signature')
			RETURNING ${CHANGE_ORDER_COLUMNS}
		`,
            [changeOrderId, projectId, tenantId, status],
          );
    return rows[0] ? toChangeOrder(rows[0]) : null;
  }

  async findUserName(userId: string): Promise<string> {
    const { rows } = await this.db.query<{ name: string }>('SELECT name FROM users WHERE id = $1', [userId]);
    return rows[0]?.name ?? '';
  }

  async findProjectName(tenantId: string, projectId: string): Promise<string> {
    const { rows } = await this.db.query<{ name: string }>('SELECT name FROM projects WHERE id = $1 AND tenant_id = $2', [
      projectId,
      tenantId,
    ]);
    return rows[0]?.name ?? '';
  }

  /** Solicitud del residente: queda en borrador y sin importes hasta que se cotice. */
  async createChangeOrderRequest(
    tenantId: string,
    projectId: string,
    userId: string,
    input: { title: string; description: string; requestedBy: string },
  ): Promise<ChangeOrder> {
    const { rows } = await this.db.query<ChangeOrderRow>(
      `INSERT INTO project_change_orders (tenant_id, project_id, title, description, cost_amount, sale_amount, status, requested_by, created_by)
       VALUES ($1, $2, $3, $4, 0, 0, 'draft', $5, $6)
       RETURNING ${CHANGE_ORDER_COLUMNS}`,
      [tenantId, projectId, input.title, input.description, input.requestedBy, userId],
    );
    return toChangeOrder(rows[0]);
  }

  /** Cotiza un borrador (o recotiza uno sin firmar). chapterId undefined conserva el actual. */
  async quoteChangeOrder(
    tenantId: string,
    projectId: string,
    changeOrderId: string,
    input: { costAmount: number; saleAmount: number; chapterId: string | null | undefined },
  ): Promise<ChangeOrder | null> {
    const { rows } = await this.db.query<ChangeOrderRow>(
      `UPDATE project_change_orders
       SET cost_amount = $4, sale_amount = $5, chapter_id = CASE WHEN $6 THEN $7::uuid ELSE chapter_id END,
           status = 'pending_signature', updated_at = now()
       WHERE id = $1 AND project_id = $2 AND tenant_id = $3 AND status IN ('draft', 'pending_signature')
       RETURNING ${CHANGE_ORDER_COLUMNS}`,
      [
        changeOrderId,
        projectId,
        tenantId,
        input.costAmount,
        input.saleAmount,
        input.chapterId !== undefined,
        input.chapterId ?? null,
      ],
    );
    return rows[0] ? toChangeOrder(rows[0]) : null;
  }

  /** Dueño y estado de un gasto; null si no existe en esa obra. */
  async findExpenseOwner(
    tenantId: string,
    projectId: string,
    expenseId: string,
  ): Promise<{ createdBy: string | null; approvalStatus: Expense['approvalStatus']; concept: string } | null> {
    const { rows } = await this.db.query<{ created_by: string | null; approval_status: Expense['approvalStatus']; concept: string }>(
      'SELECT created_by, approval_status, concept FROM project_expenses WHERE id = $1 AND project_id = $2 AND tenant_id = $3',
      [expenseId, projectId, tenantId],
    );
    return rows[0]
      ? { createdBy: rows[0].created_by, approvalStatus: rows[0].approval_status, concept: rows[0].concept }
      : null;
  }

  /** Aprueba o rechaza desde cualquier estado y deja rastro en el historial. */
  async reviewExpense(
    tenantId: string,
    projectId: string,
    expenseId: string,
    status: 'approved' | 'rejected',
    userId: string,
    reason: string | null,
  ): Promise<Expense | null> {
    return this.db.transaction(async (tx) => {
      const { rows } = await tx.query<ExpenseRow>(
        `UPDATE project_expenses SET approval_status = $4, reviewed_by = $5, reviewed_at = now(), review_reason = $6
         WHERE id = $1 AND project_id = $2 AND tenant_id = $3
         RETURNING ${EXPENSE_COLUMNS}`,
        [expenseId, projectId, tenantId, status, userId, reason],
      );
      if (!rows[0]) return null;
      await this.addReview(tx, tenantId, expenseId, status, reason, userId);
      return toExpense(rows[0]);
    });
  }

  private async addReview(
    tx: DbTx,
    tenantId: string,
    expenseId: string,
    action: 'approved' | 'rejected' | 'resubmitted',
    reason: string | null,
    userId: string,
  ): Promise<void> {
    await tx.query(
      'INSERT INTO project_expense_reviews (tenant_id, expense_id, action, reason, user_id) VALUES ($1, $2, $3, $4, $5)',
      [tenantId, expenseId, action, reason, userId],
    );
  }
}
