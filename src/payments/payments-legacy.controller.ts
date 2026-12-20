import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ZodValidationPipe } from '../common/validation/zod-validation.pipe.js';
import { ProjectScopeGuard } from '../projects/project-scope.guard.js';
import { UuidParamPipe } from '../projects/projects.validation.js';
import { CurrentAuth, RequirePermissions } from '../security/decorators.js';
import type { AuthContext } from '../security/auth-context.js';
import {
  LegacyPaymentBody,
  PAYMENT_ID_MESSAGE,
  PROJECT_ID_MESSAGE,
  type LegacyPaymentBodyInput,
} from './payments.dto.js';
import { PaymentsService } from './payments.service.js';

const projectIdPipe = new UuidParamPipe(PROJECT_ID_MESSAGE);
const paymentIdPipe = new UuidParamPipe(PAYMENT_ID_MESSAGE);

/**
 * Rutas legacy `/api/v1/crm/projects/:id/payments` (portal y clientes existentes).
 * Conservan sus permisos originales y delegan en PaymentsService.
 */
@UseGuards(ProjectScopeGuard)
@Controller('crm/projects')
export class LegacyProjectPaymentsController {
  constructor(private readonly service: PaymentsService) {}

  @RequirePermissions('projects.view')
  @Get(':id/payments')
  async list(
    @CurrentAuth() auth: AuthContext,
    @Param('id', projectIdPipe) projectId: string,
  ) {
    return { items: await this.service.legacyList(auth.tenantId, projectId) };
  }

  @RequirePermissions('costing.manage')
  @Post(':id/payments')
  add(
    @CurrentAuth() auth: AuthContext,
    @Param('id', projectIdPipe) projectId: string,
    @Body(new ZodValidationPipe(LegacyPaymentBody)) body: LegacyPaymentBodyInput,
  ) {
    return this.service.legacyAdd(auth.tenantId, projectId, auth.userId, body);
  }

  @RequirePermissions('costing.manage')
  @Delete(':id/payments/:paymentId')
  @HttpCode(204)
  async remove(
    @CurrentAuth() auth: AuthContext,
    @Param('id', projectIdPipe) projectId: string,
    @Param('paymentId', paymentIdPipe) paymentId: string,
  ): Promise<void> {
    await this.service.legacyDelete(auth.tenantId, projectId, paymentId);
  }
}
