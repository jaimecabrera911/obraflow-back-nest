import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { parseUuid } from '../common/http/helpers.js';
import { ZodValidationPipe } from '../common/validation/zod-validation.pipe.js';
import { AuthContext } from '../security/auth-context.js';
import { CurrentAuth, RequirePermissions } from '../security/decorators.js';
import { redactBudget, restoreHiddenFields } from './budget-redaction.js';
import {
  BUDGET_ID_MESSAGE,
  BudgetCreatePipes,
  BudgetUpdatePipes,
  applyPipes,
  ListBudgetsQuery,
  type ListBudgetsQueryInput,
  type SaveBudgetInput,
  UuidParamPipe,
} from './budgets.dto.js';
import type { Budget } from './budgets.repository.js';
import { BudgetsService } from './budgets.service.js';

@Controller('budgets')
export class BudgetsController {
  constructor(private readonly service: BudgetsService) {}

  @RequirePermissions('budgets.view')
  @Get()
  async list(
    @CurrentAuth() auth: AuthContext,
    @Query(new ZodValidationPipe(ListBudgetsQuery))
    query: ListBudgetsQueryInput,
  ): Promise<{ data: Budget[] }> {
    const data = await this.service.list(auth.tenantId, query);
    return { data: auth.hasPermission('budgets.margins.view') ? data : data.map(redactBudget) };
  }

  @RequirePermissions('budgets.manage')
  @Post()
  async create(
    @CurrentAuth() auth: AuthContext,
    @Body(...BudgetCreatePipes) body: SaveBudgetInput,
  ): Promise<Budget> {
    const budget = await this.service.create(auth.tenantId, auth.userId, body);
    return auth.hasPermission('budgets.margins.view') ? budget : redactBudget(budget);
  }

  @RequirePermissions('budgets.view')
  @Get(':id')
  async get(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new UuidParamPipe(BUDGET_ID_MESSAGE)) id: string,
  ): Promise<Budget> {
    const budget = await this.service.get(auth.tenantId, id);
    return auth.hasPermission('budgets.margins.view') ? budget : redactBudget(budget);
  }

  @RequirePermissions('budgets.manage')
  @Put(':id')
  async update(
    @CurrentAuth() auth: AuthContext,
    @Param('id') rawId: string,
    @Body() rawBody: unknown,
  ): Promise<Budget> {
    // El id se valida antes que el body, como en Go.
    const id = parseUuid(rawId, BUDGET_ID_MESSAGE);
    let body = applyPipes<SaveBudgetInput>(BudgetUpdatePipes, rawBody);
    if (!auth.hasPermission('budgets.margins.view'))
      body = restoreHiddenFields(await this.service.get(auth.tenantId, id), body);
    const saved = await this.service.update(auth.tenantId, id, body);
    return auth.hasPermission('budgets.margins.view') ? saved : redactBudget(saved);
  }

  @RequirePermissions('budgets.manage')
  @Delete(':id')
  @HttpCode(204)
  async delete(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new UuidParamPipe(BUDGET_ID_MESSAGE)) id: string,
  ): Promise<void> {
    await this.service.delete(auth.tenantId, id);
  }
}
