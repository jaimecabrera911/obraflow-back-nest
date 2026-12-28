import { Injectable } from '@nestjs/common';
import { ApiError } from '../common/http/api-error.js';
import { computeProjectPayments } from '../payments/payments.business.js';
import { PaymentsRepository } from '../payments/payments.repository.js';
import { TimeclockRepository } from '../timeclock/timeclock.repository.js';
import { type CloseoutInput, type CloseoutReadiness, type CloseoutRecord, CloseoutRepository } from './closeout.repository.js';

export interface Closeout extends CloseoutRecord {
  settlement: { contractTotal: number; paidTotal: number; pendingTotal: number };
}

export interface CloseoutChecklist extends CloseoutReadiness {
  pendingBalance: number | null;
}

@Injectable()
export class CloseoutService {
  constructor(
    private readonly repo: CloseoutRepository,
    private readonly payments: PaymentsRepository,
    private readonly timeclock: TimeclockRepository,
  ) {}

  async get(tenantId: string, projectId: string): Promise<Closeout | null> {
    const budgetId = await this.repo.findProjectBudgetId(tenantId, projectId);
    if (budgetId === undefined) throw new ApiError(404, 'NOT_FOUND', 'Proyecto no encontrado');
    const record = await this.repo.find(tenantId, projectId);
    return record ? this.withSettlement(tenantId, projectId, budgetId, record) : null;
  }

  async checklist(tenantId: string, projectId: string, withBalance: boolean): Promise<CloseoutChecklist> {
    // Los turnos vencidos se cierran solos; sin este barrido bloquearían la entrega.
    await this.timeclock.closeExpired(tenantId);
    const readiness = await this.repo.readiness(tenantId, projectId);
    if (!withBalance) return { ...readiness, pendingBalance: null };
    const budgetId = (await this.repo.findProjectBudgetId(tenantId, projectId)) ?? null;
    const { pendingBalance } = await this.balance(tenantId, projectId, budgetId);
    return { ...readiness, pendingBalance };
  }

  async close(tenantId: string, projectId: string, userId: string, input: CloseoutInput): Promise<Closeout> {
    await this.timeclock.closeExpired(tenantId);
    const record = await this.repo.close(tenantId, projectId, userId, input);
    const budgetId = (await this.repo.findProjectBudgetId(tenantId, projectId)) ?? null;
    return this.withSettlement(tenantId, projectId, budgetId, record);
  }

  private async balance(tenantId: string, projectId: string, budgetId: string | null) {
    const budget = budgetId ? await this.payments.findBudget(tenantId, budgetId) : null;
    const payments = await this.payments.listPayments(tenantId, projectId);
    const changeOrders = await this.payments.approvedChangeOrderTotals(tenantId, [projectId]);
    return computeProjectPayments(budget, payments, new Date(), changeOrders.get(projectId) ?? 0);
  }

  private async withSettlement(
    tenantId: string,
    projectId: string,
    budgetId: string | null,
    record: CloseoutRecord,
  ): Promise<Closeout> {
    const calc = await this.balance(tenantId, projectId, budgetId);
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
