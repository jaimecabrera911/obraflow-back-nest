import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put } from '@nestjs/common';
import { ApiError } from '../common/http/api-error.js';
import { parseUuid } from '../common/http/helpers.js';
import { ZodValidationPipe } from '../common/validation/zod-validation.pipe.js';
import type { AuthContext } from '../security/auth-context.js';
import { CurrentAuth, RequirePermissions } from '../security/decorators.js';
import { BudgetTemplatesRepository, type BudgetTemplate } from './budget-templates.repository.js';
import { BudgetTemplateBody, type BudgetTemplateInput } from './budget-templates.schemas.js';

/**
 * Plantillas propias de la empresa. Llevan costos y márgenes, así que todas las rutas
 * exigen budgets.margins.view (RN-001).
 */
@Controller('budget-templates')
export class BudgetTemplatesController {
  constructor(private readonly repo: BudgetTemplatesRepository) {}

  @RequirePermissions('budgets.view', 'budgets.margins.view')
  @Get()
  async list(@CurrentAuth() auth: AuthContext): Promise<{ data: BudgetTemplate[] }> {
    return { data: await this.repo.list(auth.tenantId) };
  }

  @RequirePermissions('budgets.manage', 'budgets.margins.view')
  @Post()
  async create(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(BudgetTemplateBody)) body: BudgetTemplateInput,
  ): Promise<BudgetTemplate> {
    const template = await this.repo.create(auth.tenantId, auth.userId, body);
    if (!template) throw new ApiError(409, 'CONFLICT', 'El ID de la plantilla no está disponible');
    return template;
  }

  @RequirePermissions('budgets.manage', 'budgets.margins.view')
  @Put(':id')
  async update(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(BudgetTemplateBody)) body: BudgetTemplateInput,
  ): Promise<BudgetTemplate> {
    const templateId = parseUuid(id, 'El ID de la plantilla debe ser un UUID válido');
    const template = await this.repo.update(auth.tenantId, templateId, body);
    if (!template) throw new ApiError(404, 'NOT_FOUND', 'La plantilla no existe');
    return template;
  }

  @RequirePermissions('budgets.manage', 'budgets.margins.view')
  @Delete(':id')
  @HttpCode(204)
  async delete(@CurrentAuth() auth: AuthContext, @Param('id') id: string): Promise<void> {
    const templateId = parseUuid(id, 'El ID de la plantilla debe ser un UUID válido');
    if (!(await this.repo.delete(auth.tenantId, templateId)))
      throw new ApiError(404, 'NOT_FOUND', 'La plantilla no existe');
  }
}
