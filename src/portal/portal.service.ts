import { Injectable } from '@nestjs/common';
import { BudgetsRepository } from '../budgets/budgets.repository.js';
import { assertNotLiquidated } from '../projects/project-open.js';
import { ApiError } from '../common/http/api-error.js';
import { isoUtc } from '../common/http/helpers.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import type { NotificationType } from '../notifications/notifications.types.js';
import { computeProjectPayments } from '../payments/payments.business.js';
import { PaymentsRepository } from '../payments/payments.repository.js';
import {
  PortalRepository,
  type PortalLink,
  type PortalProjectRow,
  type PortalTarget,
  type SignatureEvidence,
} from './portal.repository.js';
import type { PortalFeedbackInput } from './portal.schemas.js';
import { hashPortalToken, isPortalToken, newPortalToken } from './portal.tokens.js';
import { buildPortalProposal, type PortalBudgetRow } from './portal.view.js';

/** Respuesta única para token desconocido, vencido o revocado. */
const LINK_NOT_FOUND = () => new ApiError(404, 'NOT_FOUND', 'El enlace no existe o ya no está disponible');

const CLIENT_VISIBLE_STATUSES = new Set(['sent', 'approved', 'frozen']);

interface Scope {
  link: PortalLink;
  budget: PortalBudgetRow | null;
  project: PortalProjectRow | null;
}

@Injectable()
export class PortalService {
  constructor(
    private readonly repo: PortalRepository,
    private readonly budgets: BudgetsRepository,
    private readonly payments: PaymentsRepository,
    private readonly notifications: NotificationsService,
  ) {}

  async createBudgetLink(tenantId: string, userId: string, budgetId: string, includeBalance = false) {
    const link = await this.createLink(tenantId, userId, 'budget', budgetId, includeBalance);
    await this.budgets.startNewVersionIfChangesRequested(tenantId, budgetId);
    await this.budgets.markSent(tenantId, budgetId);
    return link;
  }

  createProjectLink(tenantId: string, userId: string, projectId: string) {
    return this.createLink(tenantId, userId, 'project', projectId);
  }

  revoke(tenantId: string, target: PortalTarget, targetId: string): Promise<void> {
    return this.repo.revokeLinks(tenantId, target, targetId);
  }

  async view(token: string) {
    const { link, budget, project } = await this.scope(token);
    const visible = budget && CLIENT_VISIBLE_STATUSES.has(budget.status) ? budget : null;
    if (visible && (await this.repo.markOpened(link.tenantId, visible.id))) {
      await this.notifyBudget(link.tenantId, visible, 'proposal_opened', 'Propuesta abierta', 'abrió la propuesta');
    }
    const changeOrders = project ? await this.repo.listChangeOrders(link.tenantId, project.id) : [];
    const logs = project ? await this.repo.listVisibleLogs(link.tenantId, project.id) : [];

    return {
      company: { name: link.companyName },
      client: { name: project?.client_name || budget?.client_name || '' },
      proposal: visible ? buildPortalProposal(visible) : null,
      project: project
        ? {
            id: project.id,
            name: project.name,
            address: project.address,
            status: project.status,
            progressPct: project.progress_pct,
          }
        : null,
      // Los cobros exigen payments.view al crear el enlace (de obra, o de presupuesto marcado).
      balance: (link.projectId || link.includeBalance) && project ? await this.balance(link.tenantId, project) : null,
      closeout: project ? await this.repo.findCloseout(link.tenantId, project.id) : null,
      changeOrders: changeOrders.map((co) => ({
        id: co.id,
        title: co.title,
        description: co.description,
        saleAmount: co.sale_amount,
        status: co.status,
        approvedAt: co.approved_at ? isoUtc(co.approved_at) : null,
      })),
      dailyLogs: logs.map((log) => ({
        ...log,
        photos: log.photos.map((photo) => ({ ...photo, url: `/public/portal/${token}/photos/${photo.id}` })),
      })),
    };
  }

  async photo(token: string, photoId: string) {
    const { link, project } = await this.scope(token);
    const file = project ? await this.repo.findVisiblePhoto(link.tenantId, project.id, photoId) : null;
    if (!file) throw LINK_NOT_FOUND();
    return file;
  }

  async signProposal(token: string, evidence: SignatureEvidence) {
    const { link, budget } = await this.scope(token);
    if (!budget || !CLIENT_VISIBLE_STATUSES.has(budget.status))
      throw new ApiError(404, 'NOT_FOUND', 'No hay una propuesta disponible para firmar');
    if (!(await this.repo.signProposal(link.tenantId, budget.id, evidence)))
      throw new ApiError(409, 'ALREADY_SIGNED', 'La propuesta ya fue firmada');
    // Mismo efecto que la aprobación interna: la obra y sus capítulos de costo nacen aquí.
    const approved = await this.budgets.findById(budget.id, link.tenantId);
    if (approved) await this.budgets.ensureProjectForApprovedBudget(link.tenantId, approved);
    await this.notifyBudget(link.tenantId, budget, 'proposal_signed', 'Propuesta firmada', 'firmó la propuesta');
    return this.view(token);
  }

  async signChangeOrder(token: string, changeOrderId: string, evidence: SignatureEvidence) {
    const { link, project } = await this.scope(token);
    assertNotLiquidated(project?.status);
    const result = project
      ? await this.repo.signChangeOrder(link.tenantId, project.id, changeOrderId, evidence)
      : 'not_found';
    if (result === 'not_found') throw new ApiError(404, 'NOT_FOUND', 'Orden de cambio no encontrada');
    if (result === 'not_pending')
      throw new ApiError(409, 'CHANGE_ORDER_NOT_PENDING', 'La orden de cambio ya fue aprobada o rechazada');
    if (project) {
      await this.notifyProject(link.tenantId, project, 'change_order_signed', 'Orden de cambio firmada', 'firmó');
    }
    return this.view(token);
  }

  async rejectChangeOrder(token: string, changeOrderId: string, input: PortalFeedbackInput) {
    const { link, project } = await this.scope(token);
    assertNotLiquidated(project?.status);
    const result = project
      ? await this.repo.rejectChangeOrder(link.tenantId, project.id, changeOrderId, input.name, input.comment)
      : 'not_found';
    if (result === 'not_found') throw new ApiError(404, 'NOT_FOUND', 'Orden de cambio no encontrada');
    if (result === 'not_pending')
      throw new ApiError(409, 'CHANGE_ORDER_NOT_PENDING', 'La orden de cambio ya fue aprobada o rechazada');
    if (project) {
      await this.notifyProject(link.tenantId, project, 'change_order_rejected', 'Orden de cambio rechazada', 'rechazó');
    }
    return this.view(token);
  }

  async requestChanges(token: string, input: PortalFeedbackInput) {
    const { link, budget } = await this.scope(token);
    if (!budget || !CLIENT_VISIBLE_STATUSES.has(budget.status))
      throw new ApiError(404, 'NOT_FOUND', 'No hay una propuesta disponible');
    if (!(await this.repo.requestChanges(link.tenantId, budget.id, input.name, input.comment)))
      throw new ApiError(409, 'ALREADY_SIGNED', 'La propuesta ya fue firmada');
    await this.notifyBudget(
      link.tenantId,
      budget,
      'proposal_changes_requested',
      'Cambios solicitados a la propuesta',
      'pidió cambios a la propuesta',
    );
    return this.view(token);
  }

  private notifyBudget(tenantId: string, budget: PortalBudgetRow, type: NotificationType, title: string, verb: string) {
    return this.notifications.notify(tenantId, {
      type,
      title,
      body: `El cliente ${budget.client_name} ${verb} "${budget.title}".`,
      entityType: 'budget',
      entityId: budget.id,
    });
  }

  private notifyProject(tenantId: string, project: PortalProjectRow, type: NotificationType, title: string, verb: string) {
    return this.notifications.notify(tenantId, {
      type,
      title,
      body: `El cliente ${project.client_name} ${verb} una orden de cambio en la obra ${project.name}.`,
      entityType: 'project',
      entityId: project.id,
    });
  }

  private async createLink(
    tenantId: string,
    userId: string,
    target: PortalTarget,
    targetId: string,
    includeBalance = false,
  ) {
    const token = newPortalToken();
    const created = await this.repo.createLink(tenantId, target, targetId, hashPortalToken(token), userId, includeBalance);
    if (!created)
      throw new ApiError(404, 'NOT_FOUND', target === 'budget' ? 'El presupuesto no existe' : 'El proyecto no existe');
    return { token, expiresAt: created.expiresAt };
  }

  private async scope(token: string): Promise<Scope> {
    const link = isPortalToken(token) ? await this.repo.findActiveLink(hashPortalToken(token)) : null;
    if (!link) throw LINK_NOT_FOUND();
    let project: PortalProjectRow | null = null;
    let budgetId = link.budgetId;
    if (link.projectId) {
      project = await this.repo.findProject(link.tenantId, { projectId: link.projectId });
      budgetId = project?.budget_id ?? null;
    } else if (link.budgetId) {
      project = await this.repo.findProject(link.tenantId, { budgetId: link.budgetId });
    }
    const budget = budgetId ? await this.repo.findBudget(link.tenantId, budgetId) : null;
    return { link, budget, project };
  }

  private async balance(tenantId: string, project: PortalProjectRow) {
    const budget = project.budget_id ? await this.payments.findBudget(tenantId, project.budget_id) : null;
    const payments = await this.payments.listPayments(tenantId, project.id);
    const changeOrders = await this.payments.approvedChangeOrderTotals(tenantId, [project.id]);
    const calc = computeProjectPayments(budget, payments, new Date(), changeOrders.get(project.id) ?? 0);
    return {
      contractTotal: calc.contractTotal,
      paidTotal: calc.totalPaid,
      pendingTotal: calc.pendingBalance,
      payments: payments
        .filter((p) => !p.voidedAt)
        .map((p) => ({ date: p.date, method: p.method, amount: p.amount, reference: p.reference })),
    };
  }
}
