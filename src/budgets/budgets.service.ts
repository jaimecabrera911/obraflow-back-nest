import { Injectable } from '@nestjs/common';
import { ApiError } from '../common/http/api-error.js';
import { isUniqueViolation } from '../common/http/helpers.js';
import type { SaveBudgetInput } from './budgets.dto.js';
import {
  type Budget,
  type BudgetListQuery,
  BudgetsRepository,
} from './budgets.repository.js';

/** RN-004: un presupuesto no pasa a approved/frozen sin la firma del cliente (nombre y trazo). */
function assertSignedIfApproved(input: SaveBudgetInput): void {
  if (input.status !== 'approved' && input.status !== 'frozen') return;
  const filled = (v: unknown): boolean => typeof v === 'string' && v.trim() !== '';
  if (filled(input.signature?.signer_name) && filled(input.signature?.signature_png_base64)) return;
  throw new ApiError(
    400,
    'SIGNATURE_REQUIRED',
    'Para aprobar el presupuesto se requiere la firma del cliente (RN-004)',
  );
}

@Injectable()
export class BudgetsService {
  constructor(private readonly repo: BudgetsRepository) {}

  list(tenantId: string, query: BudgetListQuery): Promise<Budget[]> {
    return this.repo.list(tenantId, query);
  }

  async get(tenantId: string, id: string): Promise<Budget> {
    const item = await this.repo.findById(id, tenantId);
    if (!item) throw new ApiError(404, 'NOT_FOUND', 'El presupuesto no existe');
    return item;
  }

  async create(
    tenantId: string,
    userId: string,
    input: SaveBudgetInput,
  ): Promise<Budget> {
    assertSignedIfApproved(input);
    await this.assertDealExists(input.dealId, tenantId);
    let budget: Budget;
    try {
      budget = await this.repo.create(tenantId, userId, input);
    } catch (err) {
      if (isUniqueViolation(err))
        throw new ApiError(
          409,
          'CONFLICT',
          'Ya existe un presupuesto con ese ID',
        );
      throw err;
    }
    await this.syncDeal(tenantId, budget);
    return budget;
  }

  async update(
    tenantId: string,
    id: string,
    input: SaveBudgetInput,
  ): Promise<Budget> {
    assertSignedIfApproved(input);
    await this.assertDealExists(input.dealId, tenantId);
    const budget = await this.repo.update(id, tenantId, input);
    if (!budget) throw await this.notUpdatable(id, tenantId);
    await this.syncDeal(tenantId, budget);
    return budget;
  }

  /** Aprobado gana el trato y crea la obra; antes de eso, el trato queda al menos en presupuesto. */
  private async syncDeal(tenantId: string, budget: Budget): Promise<void> {
    if (budget.status === 'approved' || budget.status === 'frozen') {
      await this.repo.ensureProjectForApprovedBudget(tenantId, budget);
    } else if (budget.dealId) {
      await this.repo.moveDealToBudgeting(tenantId, budget.dealId);
    }
  }

  async delete(tenantId: string, id: string): Promise<void> {
    const deleted = await this.repo.delete(id, tenantId);
    if (!deleted) throw await this.notUpdatable(id, tenantId);
  }

  /** RN-004: un presupuesto aprobado y firmado queda congelado; el repositorio no lo toca y aquí se explica por qué. */
  private async notUpdatable(id: string, tenantId: string): Promise<ApiError> {
    return (await this.repo.findById(id, tenantId))
      ? new ApiError(
          409,
          'BUDGET_LOCKED',
          'El presupuesto está aprobado y firmado; los cambios requieren una orden de cambio',
        )
      : new ApiError(404, 'NOT_FOUND', 'El presupuesto no existe');
  }

  private async assertDealExists(
    dealId: string | null,
    tenantId: string,
  ): Promise<void> {
    if (dealId === null) return;
    const exists = await this.repo.dealExistsForTenant(dealId, tenantId);
    if (!exists)
      throw new ApiError(404, 'NOT_FOUND', 'El trato asociado no existe');
  }
}
