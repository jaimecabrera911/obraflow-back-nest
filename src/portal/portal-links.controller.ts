import { Controller, Delete, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import { parseUuid } from '../common/http/helpers.js';
import { ProjectScopeGuard } from '../projects/project-scope.guard.js';
import type { AuthContext } from '../security/auth-context.js';
import { CurrentAuth, RequirePermissions } from '../security/decorators.js';
import { PortalService } from './portal.service.js';

const BUDGET_ID_MESSAGE = 'El ID del presupuesto debe ser un UUID válido';
const PROJECT_ID_MESSAGE = 'El ID del proyecto debe ser un UUID válido';

/** Creación y revocación de enlaces del portal (rutas autenticadas). */
@Controller()
export class PortalLinksController {
  constructor(private readonly service: PortalService) {}

  @RequirePermissions('budgets.margins.view', 'budgets.manage')
  @Post('budgets/:id/portal-link')
  createForBudget(@CurrentAuth() auth: AuthContext, @Param('id') id: string) {
    return this.service.createBudgetLink(
      auth.tenantId,
      auth.userId,
      parseUuid(id, BUDGET_ID_MESSAGE),
      auth.hasPermission('payments.view'),
    );
  }

  @RequirePermissions('budgets.margins.view', 'budgets.manage')
  @Delete('budgets/:id/portal-link')
  @HttpCode(204)
  revokeForBudget(@CurrentAuth() auth: AuthContext, @Param('id') id: string): Promise<void> {
    return this.service.revoke(auth.tenantId, 'budget', parseUuid(id, BUDGET_ID_MESSAGE));
  }

  @UseGuards(ProjectScopeGuard)
  @RequirePermissions('projects.manage', 'payments.view')
  @Post('crm/projects/:id/portal-link')
  createForProject(@CurrentAuth() auth: AuthContext, @Param('id') id: string) {
    return this.service.createProjectLink(auth.tenantId, auth.userId, parseUuid(id, PROJECT_ID_MESSAGE));
  }

  @UseGuards(ProjectScopeGuard)
  @RequirePermissions('projects.manage', 'payments.view')
  @Delete('crm/projects/:id/portal-link')
  @HttpCode(204)
  revokeForProject(@CurrentAuth() auth: AuthContext, @Param('id') id: string): Promise<void> {
    return this.service.revoke(auth.tenantId, 'project', parseUuid(id, PROJECT_ID_MESSAGE));
  }
}
