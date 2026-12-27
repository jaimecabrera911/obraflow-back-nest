import { projectClosedError } from '../projects/project-open.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { isUniqueViolation } from '../common/http/helpers.js';
import { Injectable } from '@nestjs/common';
import { ApiError } from '../common/http/api-error.js';
import { CostingRepository } from './costing.repository.js';
import {
  EXPENSE_CATEGORIES,
  type ChangeOrder,
  type ChangeOrderSignature,
  type CostingChapter,
  type CreateChangeOrderInput,
  type CreateChapterInput,
  type CreateExpenseInput,
  type Expense,
  type ExpenseReceipt,
  type ExpenseReceiptFile,
  type ProjectCosting,
} from './costing.types.js';

/** Redondeo a 2 decimales como math.Round(v*100)/100 de Go (mitad lejos de cero). */
export function round2(v: number): number {
  const x = v * 100;
  const rounded = x < 0 ? -Math.round(-x) : Math.round(x);
  return rounded / 100;
}

export function utilizationStatus(pct: number): string {
  if (pct >= 100) return 'danger';
  if (pct >= 85) return 'warning';
  return 'normal';
}

const UUID_PART = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';
/** Forma de `url` que devuelve POST expense-receipts (con o sin el prefijo de la API). */
const RECEIPT_URL = new RegExp(
  `^(?:/api/v1)?/crm/projects/(${UUID_PART})/expense-receipts/(${UUID_PART})/file$`,
);

const asRecord = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
const normalizeName = (v: unknown): string =>
  (typeof v === 'string' ? v : '').trim().toLocaleLowerCase('es-CO').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const numberOf = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

function directCost(chapter: Record<string, unknown>): number {
  const items = Array.isArray(chapter.items) ? chapter.items.map(asRecord) : [];
  return items.reduce(
    (total, it) =>
      total + numberOf(it.quantity) * (numberOf(it.unitCostInternal) || numberOf(it.unit_cost_internal)),
    0,
  );
}

function apiError(status: number, code: string, message: string): ApiError {
  return new ApiError(status, code, message);
}

@Injectable()
export class CostingService {
  constructor(
    private readonly repo: CostingRepository,
    private readonly notifications: NotificationsService,
  ) {}

  async getProjectCosting(
    tenantId: string,
    projectId: string,
    /** Sin costing.manage: el detalle solo trae los gastos propios (los totales siguen siendo de la obra). */
    onlyExpensesBy?: string,
  ): Promise<ProjectCosting> {
    await this.assertProjectExists(tenantId, projectId);

    const chapters = await this.repo.listChapters(tenantId, projectId);
    const expenses = await this.repo.listExpenses(tenantId, projectId);
    const changeOrders = await this.repo.listChangeOrders(tenantId, projectId);

    const spentByChapter = new Map<string, number>();
    let unallocatedSpent = 0;
    let pendingSpent = 0;
    for (const exp of expenses) {
      if (exp.approvalStatus === 'pending') pendingSpent += exp.amount;
      if (exp.approvalStatus === 'pending' || exp.approvalStatus === 'rejected') continue;
      if (exp.chapterId) {
        spentByChapter.set(
          exp.chapterId,
          (spentByChapter.get(exp.chapterId) ?? 0) + exp.amount,
        );
      } else {
        unallocatedSpent += exp.amount;
      }
    }

    // Solo las órdenes aprobadas suman al presupuesto.
    const coByChapter = new Map<string, number>();
    let unallocatedCO = 0;
    for (const co of changeOrders) {
      if (co.status !== 'approved') continue;
      if (co.chapterId) {
        coByChapter.set(
          co.chapterId,
          (coByChapter.get(co.chapterId) ?? 0) + co.costAmount,
        );
      } else {
        unallocatedCO += co.costAmount;
      }
    }

    let totalBudget = 0;
    let totalSpent = 0;
    const computed: CostingChapter[] = chapters.map((ch) => {
      const changeOrdersCost = round2(coByChapter.get(ch.id) ?? 0);
      const currentBudget = round2(ch.baseCost + changeOrdersCost);
      const actualSpent = round2(spentByChapter.get(ch.id) ?? 0);
      const variance = round2(currentBudget - actualSpent);
      const utilizationPct =
        currentBudget > 0 ? round2((actualSpent / currentBudget) * 100) : 0;

      totalBudget += currentBudget;
      totalSpent += actualSpent;

      return {
        ...ch,
        changeOrdersCost,
        currentBudget,
        actualSpent,
        variance,
        utilizationPct,
        status: utilizationStatus(utilizationPct),
      };
    });

    totalBudget = round2(totalBudget + unallocatedCO);
    totalSpent = round2(totalSpent + unallocatedSpent);
    const remaining = round2(totalBudget - totalSpent);
    const utilizationPct =
      totalBudget > 0 ? round2((totalSpent / totalBudget) * 100) : 0;

    return {
      projectId,
      chapters: computed,
      expenses: onlyExpensesBy ? await this.repo.listExpenses(tenantId, projectId, onlyExpensesBy) : expenses,
      changeOrders,
      summary: { totalBudget, totalSpent, pendingSpent: round2(pendingSpent), remaining, utilizationPct },
    };
  }

  async createChapter(
    tenantId: string,
    projectId: string,
    input: CreateChapterInput,
  ): Promise<CostingChapter> {
    await this.assertProjectExists(tenantId, projectId);

    const name = input.name.trim();
    if (name === '') {
      throw apiError(
        400,
        'VALIDATION_ERROR',
        'El nombre de la sección es obligatorio',
      );
    }
    if (input.baseCost < 0) {
      throw apiError(
        400,
        'VALIDATION_ERROR',
        'El presupuesto base debe ser mayor o igual a cero',
      );
    }
    await this.assertBaseCostAllowed(tenantId, projectId, name, input.baseCost);
    return this.repo.createChapter(tenantId, projectId, {
      ...input,
      name,
    });
  }

  async createExpense(
    tenantId: string,
    projectId: string,
    userId: string,
    input: CreateExpenseInput,
    allowClosed = true,
  ): Promise<Expense> {
    const requestId = input.clientRequestId ?? null;
    // Un reintento devuelve el gasto ya creado, aunque el estado de la obra haya cambiado desde entonces.
    const previous = requestId ? await this.previousExpense(tenantId, projectId, requestId) : null;
    if (previous) return previous;
    // Después del reintento: un gasto ya creado se devuelve aunque la obra se haya entregado.
    if (!allowClosed && (await this.repo.isProjectCompleted(tenantId, projectId))) throw projectClosedError();
    const normalized = await this.normalizeExpenseInput(
      tenantId,
      projectId,
      input,
    );
    await this.assertStoredReceipt(tenantId, projectId, normalized.receiptUrl);
    try {
      const created = await this.repo.createExpense(tenantId, projectId, userId, { ...normalized, clientRequestId: requestId });
      if (created.approvalStatus === 'pending') await this.notifyPendingExpense(tenantId, projectId);
      return created;
    } catch (err) {
      const concurrent =
        requestId && isUniqueViolation(err) ? await this.previousExpense(tenantId, projectId, requestId) : null;
      if (concurrent) return concurrent;
      throw err;
    }
  }

  private async previousExpense(tenantId: string, projectId: string, requestId: string): Promise<Expense | null> {
    const expense = await this.repo.findExpenseByClientRequest(tenantId, requestId);
    if (expense && expense.projectId !== projectId) {
      throw apiError(409, 'CLIENT_REQUEST_ID_CONFLICT', 'El identificador de la solicitud ya se usó en otra obra');
    }
    return expense;
  }

  async updateExpense(
    tenantId: string,
    projectId: string,
    expenseId: string,
    input: CreateExpenseInput,
  ): Promise<Expense> {
    const normalized = await this.normalizeExpenseInput(
      tenantId,
      projectId,
      input,
    );
    const currentReceipt = await this.repo.findExpenseReceiptUrl(tenantId, projectId, expenseId);
    if (currentReceipt === null) {
      throw apiError(404, 'NOT_FOUND', 'Gasto no encontrado');
    }
    // Un comprobante que no cambia se conserva: hay gastos antiguos con referencias previas a la validación.
    if (normalized.receiptUrl !== currentReceipt) {
      await this.assertStoredReceipt(tenantId, projectId, normalized.receiptUrl);
    }
    const previousStatus = await this.repo.findExpenseStatus(tenantId, projectId, expenseId);
    const updated = await this.repo.updateExpense(
      tenantId,
      projectId,
      expenseId,
      normalized,
    );
    if (!updated) {
      throw apiError(404, 'NOT_FOUND', 'Gasto no encontrado');
    }
    if (updated.approvalStatus === 'pending' && previousStatus !== 'pending') {
      await this.notifyPendingExpense(tenantId, projectId);
    }
    return updated;
  }

  async deleteExpense(
    tenantId: string,
    projectId: string,
    expenseId: string,
  ): Promise<void> {
    const deleted = await this.repo.deleteExpense(
      tenantId,
      projectId,
      expenseId,
    );
    if (!deleted) {
      throw apiError(404, 'NOT_FOUND', 'Gasto no encontrado');
    }
  }

  async uploadExpenseReceipt(
    tenantId: string,
    projectId: string,
    userId: string,
    contentType: string,
    data: Buffer,
  ): Promise<ExpenseReceipt> {
    await this.assertProjectExists(tenantId, projectId);
    return this.repo.createExpenseReceipt(
      tenantId,
      projectId,
      userId,
      contentType,
      data,
    );
  }

  async getExpenseReceiptFile(
    tenantId: string,
    projectId: string,
    receiptId: string,
    onlyOwnedBy?: string,
  ): Promise<ExpenseReceiptFile> {
    if (onlyOwnedBy && !(await this.repo.isOwnReceipt(tenantId, projectId, receiptId, onlyOwnedBy))) {
      throw apiError(404, 'NOT_FOUND', 'Comprobante no encontrado');
    }
    const file = await this.repo.findExpenseReceiptFile(
      tenantId,
      projectId,
      receiptId,
    );
    if (!file) {
      throw apiError(404, 'NOT_FOUND', 'El comprobante no existe');
    }
    return file;
  }

  async createChangeOrder(
    tenantId: string,
    projectId: string,
    userId: string,
    input: CreateChangeOrderInput,
  ): Promise<ChangeOrder> {
    await this.assertProjectExists(tenantId, projectId);

    const title = input.title.trim();
    const description = input.description.trim();
    const requestedBy = input.requestedBy.trim();

    if (title === '') {
      throw apiError(
        400,
        'VALIDATION_ERROR',
        'El título de la orden de cambio es obligatorio',
      );
    }
    if (input.saleAmount <= 0) {
      throw apiError(
        400,
        'VALIDATION_ERROR',
        'El valor de venta al cliente debe ser mayor a cero',
      );
    }
    if (input.costAmount < 0) {
      throw apiError(
        400,
        'VALIDATION_ERROR',
        'El costo estimado no puede ser negativo',
      );
    }

    const chapterId = await this.resolveChapterId(
      tenantId,
      projectId,
      input.chapterId,
    );
    return this.repo.createChangeOrder(tenantId, projectId, userId, {
      chapterId,
      title,
      description:
        description || 'Modificación o adicional solicitado en obra.',
      costAmount: input.costAmount,
      saleAmount: input.saleAmount,
      requestedBy: requestedBy || 'Usuario',
    });
  }

  async updateChangeOrderStatus(
    tenantId: string,
    projectId: string,
    changeOrderId: string,
    status: 'approved' | 'rejected',
    signature: ChangeOrderSignature | null,
  ): Promise<ChangeOrder> {
    if (status === 'approved' && !signature) {
      throw apiError(
        400,
        'SIGNATURE_REQUIRED',
        'Para aprobar la orden de cambio se requiere la firma del cliente, su nombre y documento (RN-002)',
      );
    }
    const updated = await this.repo.updateChangeOrderStatus(
      tenantId,
      projectId,
      changeOrderId,
      status,
      signature,
    );
    if (!updated) throw await this.changeOrderNotPending(tenantId, projectId, changeOrderId);
    return updated;
  }

  async reviewExpense(
    tenantId: string,
    projectId: string,
    expenseId: string,
    status: 'approved' | 'rejected',
    userId: string,
  ): Promise<Expense> {
    const reviewed = await this.repo.reviewExpense(tenantId, projectId, expenseId, status, userId);
    if (reviewed) return reviewed;
    if ((await this.repo.findExpenseStatus(tenantId, projectId, expenseId)) === null) {
      throw apiError(404, 'NOT_FOUND', 'Gasto no encontrado');
    }
    throw apiError(409, 'EXPENSE_NOT_PENDING', 'El gasto no está pendiente de aprobación');
  }

  async requestChangeOrder(
    tenantId: string,
    projectId: string,
    userId: string,
    input: { title: string; description: string },
  ): Promise<ChangeOrder> {
    await this.assertProjectExists(tenantId, projectId);
    const requestedBy = (await this.repo.findUserName(userId)) || 'Usuario';
    const created = await this.repo.createChangeOrderRequest(tenantId, projectId, userId, { ...input, requestedBy });
    const projectName = await this.repo.findProjectName(tenantId, projectId);
    await this.notifications.notify(tenantId, {
      type: 'change_order_requested',
      title: 'Solicitud de orden de cambio',
      body: `${requestedBy} solicitó una orden de cambio en la obra ${projectName}: ${input.title}.`,
      entityType: 'project',
      entityId: projectId,
    });
    return created;
  }

  async quoteChangeOrder(
    tenantId: string,
    projectId: string,
    changeOrderId: string,
    input: { costAmount: number; saleAmount: number; chapterId?: string | null },
  ): Promise<ChangeOrder> {
    await this.assertProjectExists(tenantId, projectId);
    const chapterId =
      input.chapterId === undefined ? undefined : await this.resolveChapterId(tenantId, projectId, input.chapterId);
    const quoted = await this.repo.quoteChangeOrder(tenantId, projectId, changeOrderId, { ...input, chapterId });
    if (quoted) return quoted;
    throw await this.changeOrderNotPending(tenantId, projectId, changeOrderId);
  }

  private async changeOrderNotPending(tenantId: string, projectId: string, changeOrderId: string) {
    return (await this.repo.changeOrderExists(tenantId, projectId, changeOrderId))
      ? apiError(409, 'CHANGE_ORDER_NOT_PENDING', 'La orden de cambio ya fue aprobada o rechazada')
      : apiError(404, 'NOT_FOUND', 'Orden de cambio no encontrada');
  }

  private async notifyPendingExpense(tenantId: string, projectId: string): Promise<void> {
    const projectName = await this.repo.findProjectName(tenantId, projectId);
    await this.notifications.notify(tenantId, {
      type: 'expense_pending',
      title: 'Gasto por aprobar',
      body: `Un gasto de la obra ${projectName} supera el presupuesto y espera aprobación.`,
      entityType: 'project',
      entityId: projectId,
    });
  }

  /** RN-003: la referencia debe apuntar a un comprobante subido a esta obra y empresa. */
  private async assertStoredReceipt(
    tenantId: string,
    projectId: string,
    receiptUrl: string,
  ): Promise<void> {
    const match = RECEIPT_URL.exec(receiptUrl);
    if (
      match &&
      match[1].toLowerCase() === projectId.toLowerCase() &&
      (await this.repo.expenseReceiptExists(tenantId, projectId, match[2]))
    ) {
      return;
    }
    throw apiError(
      400,
      'RECEIPT_NOT_FOUND',
      'El comprobante adjunto no existe; vuelve a subir la fotografía (RN-003)',
    );
  }

  /**
   * RN-004: con presupuesto aprobado, el costo presupuestado solo cambia con una orden de cambio. Se admite
   * trasladar una sección del propio presupuesto que aún no esté en Costos, por su costo directo.
   */
  private async assertBaseCostAllowed(
    tenantId: string,
    projectId: string,
    name: string,
    baseCost: number,
  ): Promise<void> {
    if (baseCost === 0) return;
    const budgetChapters = await this.repo.findApprovedBudgetChapters(tenantId, projectId);
    if (budgetChapters === null) return;
    const key = normalizeName(name);
    const source = budgetChapters.map(asRecord).find((c) => normalizeName(c.name) === key);
    if (source && Math.abs(directCost(source) - baseCost) <= 1) {
      const existing = await this.repo.listChapters(tenantId, projectId);
      if (!existing.some((c) => normalizeName(c.name) === key)) return;
    }
    throw apiError(
      409,
      'BUDGET_LOCKED',
      'El presupuesto de la obra está aprobado; el costo base solo cambia con una orden de cambio',
    );
  }

  private async assertProjectExists(
    tenantId: string,
    projectId: string,
  ): Promise<void> {
    const exists = await this.repo.projectExists(tenantId, projectId);
    if (!exists) {
      throw apiError(404, 'NOT_FOUND', 'Proyecto no encontrado');
    }
  }

  /** Un capítulo inexistente en el proyecto se descarta en silencio (como en Go). */
  private async resolveChapterId(
    tenantId: string,
    projectId: string,
    chapterId: string | null,
  ): Promise<string | null> {
    const chID = chapterId?.trim() ?? '';
    if (chID === '') return null;
    const exists = await this.repo.chapterExists(tenantId, projectId, chID);
    return exists ? chID : null;
  }

  private async normalizeExpenseInput(
    tenantId: string,
    projectId: string,
    input: CreateExpenseInput,
  ): Promise<CreateExpenseInput> {
    await this.assertProjectExists(tenantId, projectId);

    const concept = input.concept.trim();
    const receiptUrl = input.receiptUrl.trim();
    const vendor = input.vendor.trim();
    const registeredBy = input.registeredBy.trim();
    const date = input.date.trim();

    if (receiptUrl === '') {
      throw apiError(
        400,
        'RECEIPT_REQUIRED',
        'Es obligatorio adjuntar la fotografía del comprobante o factura (RN-003)',
      );
    }
    if (input.amount <= 0) {
      throw apiError(
        400,
        'VALIDATION_ERROR',
        'El monto del gasto debe ser mayor a cero',
      );
    }
    if (concept === '') {
      throw apiError(
        400,
        'VALIDATION_ERROR',
        'El concepto del gasto es obligatorio',
      );
    }
    if (!(EXPENSE_CATEGORIES as readonly string[]).includes(input.category)) {
      throw apiError(400, 'VALIDATION_ERROR', 'Categoría de gasto inválida');
    }

    let chapterId = await this.resolveChapterId(
      tenantId,
      projectId,
      input.chapterId,
    );

    const budgetItemId = input.budgetItemId?.trim() || null;
    if (budgetItemId) {
      const chapterName = await this.repo.findBudgetItemChapterName(
        tenantId,
        projectId,
        budgetItemId,
      );
      if (chapterName === null) {
        throw apiError(
          400,
          'VALIDATION_ERROR',
          'La partida seleccionada no pertenece al presupuesto del proyecto',
        );
      }
      if (chapterName !== '') {
        const itemChapterId = await this.repo.findCostingChapterIdByName(
          tenantId,
          projectId,
          chapterName,
        );
        if (itemChapterId) chapterId = itemChapterId;
      }
    }

    const quantity = input.quantity && input.quantity > 0 ? input.quantity : 1;
    const unit = input.unit?.trim() || 'un';
    const unitPrice =
      input.unitPrice && input.unitPrice > 0 ? input.unitPrice : input.amount;
    const taxPercentage =
      input.taxPercentage && input.taxPercentage > 0 ? input.taxPercentage : 0;

    return {
      chapterId,
      budgetItemId,
      concept,
      category: input.category,
      registeredBy: registeredBy || 'Usuario',
      amount: input.amount,
      quantity,
      unit,
      unitPrice,
      taxPercentage,
      receiptUrl,
      supplierId: input.supplierId?.trim() || null,
      vendor: vendor || 'Proveedor Local',
      date: date || new Date().toISOString().slice(0, 10),
      notes: input.notes,
    };
  }
}
