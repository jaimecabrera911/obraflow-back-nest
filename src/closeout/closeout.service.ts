import { Injectable } from '@nestjs/common';
import { ApiError } from '../common/http/api-error.js';
import { computeProjectPayments } from '../payments/payments.business.js';
import { PaymentsRepository } from '../payments/payments.repository.js';
import { type CloseoutInput, type CloseoutRecord, CloseoutRepository } from './closeout.repository.js';

export interface Closeout extends CloseoutRecord {
  settlement: { contractTotal: number; paidTotal: number; pendingTotal: number };
}

@Injectable()
export class CloseoutService {
  constructor(
    private readonly repo: CloseoutRepository,
    private readonly payments: PaymentsRepository,
  ) {}

  async get(tenantId: string, projectId: string): Promise<Closeout | null> {
    const budgetId = await this.repo.findProjectBudgetId(tenantId, projectId);
    if (budgetId === undefined) throw new ApiError(404, 'NOT_FOUND', 'Proyecto no encontrado');
    const record = await this.repo.find(tenantId, projectId);
    return record ? this.withSettlement(tenantId, projectId, budgetId, record) : null;
  }

  async close(tenantId: string, projectId: string, userId: string, input: CloseoutInput): Promise<Closeout> {
    const record = await this.repo.close(tenantId, projectId, userId, input);
    const budgetId = (await this.repo.findProjectBudgetId(tenantId, projectId)) ?? null;
    return this.withSettlement(tenantId, projectId, budgetId, record);
  }

  private async withSettlement(
    tenantId: string,
    projectId: string,
    budgetId: string | null,
    record: CloseoutRecord,
  ): Promise<Closeout> {
    const budget = budgetId ? await this.payments.findBudget(tenantId, budgetId) : null;
    const payments = await this.payments.listPayments(tenantId, projectId);
    const changeOrders = await this.payments.approvedChangeOrderTotals(tenantId, [projectId]);
    const calc = computeProjectPayments(budget, payments, new Date(), changeOrders.get(projectId) ?? 0);
    return {
      ...record,
      settlement: {
        contractTotal: calc.contractTotal,
        paidTotal: calc.totalPaid,
        pendingTotal: calc.pendingBalance,
      },
    };
  }
}
