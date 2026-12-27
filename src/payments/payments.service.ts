import { Injectable } from '@nestjs/common';
import { ApiError, validationError } from '../common/http/api-error.js';
import { round2 } from '../documents/budget-math.js';
import { getBogotaBaseDate, parseIsoDate } from '../documents/calendar-days.js';
import type { StatementBodyInput } from '../documents/documents.schemas.js';
import { TreasuryService } from '../treasury/treasury.service.js';
import { computeProjectPayments } from './payments.business.js';
import type {
  CreatePaymentInput,
  PaymentsOverviewItem,
  PaymentsOverviewResponse,
  PaymentsProjectDetail,
  PaymentDto,
  UpdatePaymentInput,
} from './payments.types.js';
import { PaymentsRepository } from './payments.repository.js';

const todayBogotaIso = (): string => getBogotaBaseDate(null);

function assertValidPaymentDate(date: string): void {
  if (!parseIsoDate(date)) {
    throw validationError('Datos inválidos', [
      { path: 'date', message: 'La fecha del abono no es válida' },
    ]);
  }
  if (date > todayBogotaIso()) {
    throw validationError('Datos inválidos', [
      { path: 'date', message: 'La fecha del abono no puede ser futura' },
    ]);
  }
}

function normalizeReference(value: string | null | undefined): string | null {
  if (value == null) return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

function normalizeBankId(value: string | null | undefined): string | null {
  if (value == null) return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

const LEGACY_NOT_FOUND = () => new ApiError(404, 'NOT_FOUND', 'El proyecto no existe');
const PAYMENT_NOT_FOUND = () => new ApiError(404, 'NOT_FOUND', 'El abono no existe');
const PAYMENT_VOIDED = () =>
  new ApiError(409, 'PAYMENT_VOIDED', 'El abono ya fue anulado y no se puede modificar');

@Injectable()
export class PaymentsService {
  constructor(
    private readonly repo: PaymentsRepository,
    private readonly treasury: TreasuryService,
  ) {}

  /** Con cuenta, el banco del abono es el de la cuenta. */
  private async accountBank(
    tenantId: string,
    accountId: string,
    bankId: string | null | undefined,
    currentAccountId?: string | null,
  ): Promise<string> {
    const account = await this.treasury.companyAccount(tenantId, accountId, currentAccountId);
    if (bankId && bankId !== account.bankId) {
      throw validationError('Datos inválidos', [{ path: 'bankId', message: 'La cuenta no pertenece a ese banco' }]);
    }
    return account.bankId;
  }

  async overview(tenantId: string, onlyUserId?: string): Promise<PaymentsOverviewResponse> {
    const projects = await this.repo.listProjects(tenantId, onlyUserId);
    const budgetIds = projects
      .map((project) => project.budget_id)
      .filter((id): id is string => typeof id === 'string' && id.length > 0);
    const budgets = await this.repo.findBudgetsByIds(tenantId, budgetIds);
    const paymentsByProject = await this.repo.listPaymentsForProjects(
      tenantId,
      projects.map((project) => project.id),
    );
    const changeOrders = await this.repo.approvedChangeOrderTotals(
      tenantId,
      projects.map((project) => project.id),
    );
    const now = new Date();

    const items: PaymentsOverviewItem[] = projects.map((project) => {
      const budget = project.budget_id ? budgets.get(project.budget_id) ?? null : null;
      const payments = paymentsByProject.get(project.id) ?? [];
      const calc = computeProjectPayments(
        budget,
        payments.map((p) => ({
          id: p.id,
          amount: p.amount,
          date: p.date,
          createdAt: p.createdAt,
          voidedAt: p.voidedAt,
        })),
        now,
        changeOrders.get(project.id) ?? 0,
      );
      return {
        project: {
          id: project.id,
          code: project.code,
          name: project.name,
          address: project.address,
          clientName: project.client_name,
          status: project.status,
          currency: project.currency,
          hasBudget: calc.hasBudget,
          hasAgreements: !calc.usedDefaults,
        },
        contractTotal: calc.contractTotal,
        changeOrdersTotal: calc.changeOrdersTotal,
        totalPaid: calc.totalPaid,
        pendingBalance: calc.pendingBalance,
        overdueAmount: calc.overdueAmount,
        creditBalance: calc.creditBalance,
        progressPercentage: calc.progressPercentage,
        overdueCount: calc.overdueCount,
        nextDueDate: calc.nextDueDate,
        paymentCount: payments.filter((p) => !p.voidedAt).length,
      };
    });

    items.sort(
      (a, b) => b.overdueAmount - a.overdueAmount || a.project.name.localeCompare(b.project.name, 'es'),
    );
    return { items };
  }

  async detail(tenantId: string, projectId: string, onlyUserId?: string): Promise<PaymentsProjectDetail> {
    const project = await this.repo.findProject(tenantId, projectId, onlyUserId);
    if (!project) throw LEGACY_NOT_FOUND();
    const budget = project.budget_id ? await this.repo.findBudget(tenantId, project.budget_id) : null;
    const payments = await this.repo.listPayments(tenantId, projectId);
    const changeOrders = await this.repo.approvedChangeOrderTotals(tenantId, [projectId]);
    const calc = computeProjectPayments(
      budget,
      payments.map((p) => ({
        id: p.id,
        amount: p.amount,
        date: p.date,
        createdAt: p.createdAt,
        voidedAt: p.voidedAt,
      })),
      new Date(),
      changeOrders.get(projectId) ?? 0,
    );
    return {
      project: {
        id: project.id,
        code: project.code,
        name: project.name,
        address: project.address,
        clientName: project.client_name,
        status: project.status,
        currency: project.currency,
        hasBudget: calc.hasBudget,
        hasAgreements: !calc.usedDefaults,
      },
      contractTotal: calc.contractTotal,
      changeOrdersTotal: calc.changeOrdersTotal,
      totalPaid: calc.totalPaid,
      pendingBalance: calc.pendingBalance,
      overdueAmount: calc.overdueAmount,
      creditBalance: calc.creditBalance,
      progressPercentage: calc.progressPercentage,
      milestones: calc.milestones,
      payments,
    };
  }

  private async assertBankValid(
    tenantId: string,
    bankId: string | null,
    allowInactive = false,
  ): Promise<void> {
    if (!bankId) return;
    const bank = await this.repo.findBank(tenantId, bankId);
    if (!bank) {
      throw validationError('Datos inválidos', [
        { path: 'bankId', message: 'El banco seleccionado no existe' },
      ]);
    }
    if (!bank.isActive && !allowInactive) {
      throw validationError('Datos inválidos', [
        { path: 'bankId', message: 'El banco seleccionado está inactivo' },
      ]);
    }
  }

  async createPayment(
    tenantId: string,
    projectId: string,
    userId: string,
    input: CreatePaymentInput,
  ): Promise<PaymentDto> {
    const project = await this.repo.findProject(tenantId, projectId);
    if (!project) throw LEGACY_NOT_FOUND();
    const date = input.date?.trim() || todayBogotaIso();
    assertValidPaymentDate(date);
    const method = input.method.trim();
    if (!method) {
      throw validationError('Datos inválidos', [
        { path: 'method', message: 'El método de pago es obligatorio' },
      ]);
    }
    const bankAccountId = normalizeBankId(input.bankAccountId);
    let bankId = normalizeBankId(input.bankId);
    if (bankAccountId) bankId = await this.accountBank(tenantId, bankAccountId, bankId);
    else await this.assertBankValid(tenantId, bankId);
    const created = await this.repo.addPayment(tenantId, projectId, userId, {
      amount: round2(input.amount),
      method: await this.treasury.resolveMethodName(tenantId, method, 'method'),
      date,
      reference: normalizeReference(input.reference),
      bankId,
      bankAccountId,
    });
    if (!created) throw LEGACY_NOT_FOUND();
    return created;
  }

  async updatePayment(
    tenantId: string,
    projectId: string,
    paymentId: string,
    input: UpdatePaymentInput,
  ): Promise<PaymentDto> {
    const existing = await this.repo.findPayment(tenantId, projectId, paymentId);
    if (!existing) throw PAYMENT_NOT_FOUND();
    if (existing.voidedAt) throw PAYMENT_VOIDED();

    const amount = input.amount ?? existing.amount;
    const method = input.method !== undefined ? input.method.trim() : existing.method;
    if (amount <= 0) {
      throw validationError('Datos inválidos', [
        { path: 'amount', message: 'El abono debe ser mayor a 0' },
      ]);
    }
    if (!method) {
      throw validationError('Datos inválidos', [
        { path: 'method', message: 'El método de pago es obligatorio' },
      ]);
    }
    const date = input.date?.trim() || existing.date;
    assertValidPaymentDate(date);
    const reference =
      input.reference !== undefined ? normalizeReference(input.reference) : existing.reference;
    let bankId = existing.bankId;
    if (input.bankId !== undefined) {
      const normalized = normalizeBankId(input.bankId);
      await this.assertBankValid(tenantId, normalized, normalized === existing.bankId);
      bankId = normalized;
    }
    let bankAccountId = existing.bankAccountId;
    if (input.bankAccountId !== undefined) {
      bankAccountId = normalizeBankId(input.bankAccountId);
      if (bankAccountId) {
        const chosen = input.bankId !== undefined ? bankId : null;
        bankId = await this.accountBank(tenantId, bankAccountId, chosen, existing.bankAccountId);
      }
    } else if (bankAccountId && bankId !== existing.bankId) {
      // Cambió el banco: la cuenta anterior ya no corresponde.
      bankAccountId = null;
    }

    const updated = await this.repo.updatePayment(tenantId, projectId, paymentId, {
      amount: round2(amount),
      method: await this.treasury.resolveMethodName(tenantId, method, 'method', existing.method),
      date,
      reference,
      bankId,
      bankAccountId,
    });
    if (!updated) throw PAYMENT_VOIDED();
    return updated;
  }

  async voidPayment(
    tenantId: string,
    projectId: string,
    paymentId: string,
    userId: string,
    reason: string,
  ): Promise<PaymentDto> {
    const existing = await this.repo.findPayment(tenantId, projectId, paymentId);
    if (!existing) throw PAYMENT_NOT_FOUND();
    if (existing.voidedAt) throw PAYMENT_VOIDED();
    const cleanReason = reason.trim();
    if (!cleanReason) {
      throw validationError('Datos inválidos', [
        { path: 'reason', message: 'El motivo de anulación es obligatorio' },
      ]);
    }
    const voided = await this.repo.voidPayment(tenantId, projectId, paymentId, userId, cleanReason);
    if (!voided) throw PAYMENT_VOIDED();
    return voided;
  }

  async statementInput(
    tenantId: string,
    projectId: string,
    onlyUserId?: string,
  ): Promise<StatementBodyInput> {
    const detail = await this.detail(tenantId, projectId, onlyUserId);
    return {
      projectName: detail.project.name,
      projectCode: detail.project.code.slice(0, 60),
      address: detail.project.address.slice(0, 300),
      clientName: detail.project.clientName.trim() || 'Cliente',
      contractValue: detail.contractTotal,
      payments: detail.payments
        .filter((p) => !p.voidedAt)
        .map((p) => ({ date: p.date, method: p.method, amount: p.amount })),
    };
  }

  async legacyList(tenantId: string, projectId: string) {
    const payments = await this.repo.listPayments(tenantId, projectId);
    return payments
      .filter((p) => !p.voidedAt)
      .map((p) => ({ id: p.id, amount: p.amount, method: p.method, date: p.date }));
  }

  async legacyAdd(
    tenantId: string,
    projectId: string,
    userId: string,
    body: { amount: number; method: string; date?: string },
  ) {
    const created = await this.createPayment(tenantId, projectId, userId, body);
    return { id: created.id, amount: created.amount, method: created.method, date: created.date };
  }

  async legacyDelete(tenantId: string, projectId: string, paymentId: string): Promise<void> {
    if (!(await this.repo.deletePayment(tenantId, projectId, paymentId))) {
      throw PAYMENT_NOT_FOUND();
    }
  }
}
