import { Injectable } from '@nestjs/common';
import { ApiError } from '../common/http/api-error.js';
import { isUniqueViolation } from '../common/http/helpers.js';
import type { SaveBudgetInput } from './budgets.dto.js';
import {
  type Budget,
  type BudgetListQuery,
  BudgetsRepository,
} from './budgets.repository.js';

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
    await this.repo.ensureProjectForApprovedBudget(tenantId, budget);
    return budget;
  }

  async update(
    tenantId: string,
    id: string,
    input: SaveBudgetInput,
  ): Promise<Budget> {
    await this.assertDealExists(input.dealId, tenantId);
    const budget = await this.repo.update(id, tenantId, input);
    if (!budget)
      throw new ApiError(404, 'NOT_FOUND', 'El presupuesto no existe');
    await this.repo.ensureProjectForApprovedBudget(tenantId, budget);
    return budget;
  }

  async delete(tenantId: string, id: string): Promise<void> {
    const deleted = await this.repo.delete(id, tenantId);
    if (!deleted)
      throw new ApiError(404, 'NOT_FOUND', 'El presupuesto no existe');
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
