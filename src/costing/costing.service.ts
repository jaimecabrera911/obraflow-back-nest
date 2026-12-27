import { Injectable } from '@nestjs/common';
import { ApiError } from '../common/http/api-error.js';
import { CostingRepository } from './costing.repository.js';
import {
  EXPENSE_CATEGORIES,
  type ChangeOrder,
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

function apiError(status: number, code: string, message: string): ApiError {
  return new ApiError(status, code, message);
}

@Injectable()
export class CostingService {
  constructor(private readonly repo: CostingRepository) {}

  async getProjectCosting(
    tenantId: string,
    projectId: string,
  ): Promise<ProjectCosting> {
    await this.assertProjectExists(tenantId, projectId);

    const chapters = await this.repo.listChapters(tenantId, projectId);
    const expenses = await this.repo.listExpenses(tenantId, projectId);
    const changeOrders = await this.repo.listChangeOrders(tenantId, projectId);

    const spentByChapter = new Map<string, number>();
    let unallocatedSpent = 0;
    for (const exp of expenses) {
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
      expenses,
      changeOrders,
      summary: { totalBudget, totalSpent, remaining, utilizationPct },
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
  ): Promise<Expense> {
    const normalized = await this.normalizeExpenseInput(
      tenantId,
      projectId,
      input,
    );
    return this.repo.createExpense(tenantId, projectId, userId, normalized);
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
    const updated = await this.repo.updateExpense(
      tenantId,
      projectId,
      expenseId,
      normalized,
    );
    if (!updated) {
      throw apiError(404, 'NOT_FOUND', 'Gasto no encontrado');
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
  ): Promise<ExpenseReceiptFile> {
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
    signature: string | null,
  ): Promise<ChangeOrder> {
    const updated = await this.repo.updateChangeOrderStatus(
      tenantId,
      projectId,
      changeOrderId,
      status,
      signature,
    );
    if (!updated) {
      throw apiError(404, 'NOT_FOUND', 'Orden de cambio no encontrada');
    }
    return updated;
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
