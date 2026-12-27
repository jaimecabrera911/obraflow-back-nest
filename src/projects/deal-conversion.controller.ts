import { Body, Controller, Param, Post } from '@nestjs/common';
import { ZodValidationPipe } from '../common/validation/zod-validation.pipe.js';
import { CurrentAuth, RequirePermissions } from '../security/decorators.js';
import type { AuthContext } from '../security/auth-context.js';
import { ProjectsService } from './projects.service.js';
import { canViewMargins } from '../security/margin-redaction.js';
import { redactProject } from './projects.redaction.js';
import { ConvertDealBody, UuidParamPipe } from './projects.validation.js';

/** Ruta de conversión: vive bajo `/crm/deals` en el Go, por eso va en su propio controlador. */
@Controller('crm/deals')
export class DealConversionController {
  constructor(private readonly projects: ProjectsService) {}

  @RequirePermissions('crm.deals.manage', 'projects.create')
  @Post(':id/convert-to-project')
  async convert(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new UuidParamPipe('El ID del trato debe ser un UUID válido'))
    dealId: string,
    @Body(new ZodValidationPipe(ConvertDealBody)) body: ConvertDealBody,
  ) {
    const result = await this.projects.convertDealToProject(auth.tenantId, dealId, body);
    return canViewMargins(auth) ? result : { ...result, project: redactProject(result.project) };
  }
}
