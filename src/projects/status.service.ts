import { Injectable } from '@nestjs/common';
import { ApiError } from '../common/http/api-error.js';
import { computeProjectPayments } from '../payments/payments.business.js';
import { PaymentsRepository } from '../payments/payments.repository.js';
import { canTransition, type ProjectStatus } from './lifecycle.js';
import { invalidTransition, ProjectStatusRepository } from './status.repository.js';

@Injectable()
export class ProjectStatusService {
  constructor(
    private readonly repo: ProjectStatusRepository,
    private readonly payments: PaymentsRepository,
  ) {}

  async change(tenantId: string, projectId: string, to: ProjectStatus, note: string, userId: string): Promise<void> {
    const project = await this.require(tenantId, projectId);
    if (!canTransition(project.status, to)) throw invalidTransition(project.status, to);
    if (to === 'completed') {
      throw new ApiError(
        409,
        'CLOSEOUT_REQUIRED',
        'La obra pasa a "Terminado / Entregado" al registrar el acta de entrega.',
      );
    }
    if (to === 'liquidated') await this.assertPaid(tenantId, projectId, project.budgetId);
    await this.repo.transition(tenantId, projectId, to, note, userId);
  }

  async history(tenantId: string, projectId: string) {
    await this.require(tenantId, projectId);
    return { items: await this.repo.history(tenantId, projectId) };
  }

  private async require(tenantId: string, projectId: string) {
    const project = await this.repo.findProject(tenantId, projectId);
    if (!project) throw new ApiError(404, 'NOT_FOUND', 'El proyecto no existe');
    return project;
  }

  private async assertPaid(tenantId: string, projectId: string, budgetId: string | null): Promise<void> {
    const budget = budgetId ? await this.payments.findBudget(tenantId, budgetId) : null;
    const payments = await this.payments.listPayments(tenantId, projectId);
    const changeOrders = await this.payments.approvedChangeOrderTotals(tenantId, [projectId]);
    const calc = computeProjectPayments(budget, payments, new Date(), changeOrders.get(projectId) ?? 0);
    if (calc.pendingBalance > 0.005) {
      throw new ApiError(409, 'LIQUIDATION_PENDING', 'La obra tiene saldo pendiente de cobro');
    }
  }
}
