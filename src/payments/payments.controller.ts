import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Res,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { ZodValidationPipe } from '../common/validation/zod-validation.pipe.js';
import { DocumentsService, type PdfFile } from '../documents/documents.service.js';
import { NotLiquidatedGuard } from '../projects/project-open.js';
import { ProjectScopeGuard } from '../projects/project-scope.guard.js';
import { UuidParamPipe } from '../projects/projects.validation.js';
import { CurrentAuth, RequirePermissions } from '../security/decorators.js';
import type { AuthContext } from '../security/auth-context.js';
import {
  CreatePaymentBody,
  PAYMENT_ID_MESSAGE,
  PROJECT_ID_MESSAGE,
  UpdatePaymentBody,
  VoidPaymentBody,
  type CreatePaymentBodyInput,
  type UpdatePaymentBodyInput,
  type VoidPaymentBodyInput,
} from './payments.dto.js';
import { PaymentsService } from './payments.service.js';

const paymentIdPipe = new UuidParamPipe(PAYMENT_ID_MESSAGE);
const projectIdPipe = new UuidParamPipe(PROJECT_ID_MESSAGE);

function sendPdf(res: Response, file: PdfFile): StreamableFile {
  res.set({
    'Content-Type': 'application/pdf',
    'Content-Disposition': `attachment; filename="${file.fileName}"`,
    'Content-Length': String(file.buffer.length),
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  return new StreamableFile(file.buffer, { type: 'application/pdf' });
}

/** Módulo de Cobros: cuentas por cobrar de obras con hitos y abonos. */
@UseGuards(ProjectScopeGuard)
@Controller('payments')
export class PaymentsController {
  constructor(
    private readonly service: PaymentsService,
    private readonly documents: DocumentsService,
  ) {}

  @RequirePermissions('payments.view')
  @Get('overview')
  overview(@CurrentAuth() auth: AuthContext) {
    const onlyMine = auth.hasPermission('projects.view_all') ? undefined : auth.userId;
    return this.service.overview(auth.tenantId, onlyMine);
  }

  @RequirePermissions('payments.view')
  @Get('projects/:projectId')
  detail(
    @CurrentAuth() auth: AuthContext,
    @Param('projectId', projectIdPipe) projectId: string,
  ) {
    const onlyMine = auth.hasPermission('projects.view_all') ? undefined : auth.userId;
    return this.service.detail(auth.tenantId, projectId, onlyMine);
  }

  @RequirePermissions('payments.view')
  @Get('projects/:projectId/statement.pdf')
  async statement(
    @CurrentAuth() auth: AuthContext,
    @Param('projectId', projectIdPipe) projectId: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const onlyMine = auth.hasPermission('projects.view_all') ? undefined : auth.userId;
    const body = await this.service.statementInput(auth.tenantId, projectId, onlyMine);
    return sendPdf(res, await this.documents.statement(auth.tenantId, body));
  }

  @RequirePermissions('payments.manage')
  @UseGuards(NotLiquidatedGuard)
  @Post('projects/:projectId/payments')
  create(
    @CurrentAuth() auth: AuthContext,
    @Param('projectId', projectIdPipe) projectId: string,
    @Body(new ZodValidationPipe(CreatePaymentBody)) body: CreatePaymentBodyInput,
  ) {
    return this.service.createPayment(auth.tenantId, projectId, auth.userId, body);
  }

  @RequirePermissions('payments.manage')
  @UseGuards(NotLiquidatedGuard)
  @Patch('projects/:projectId/payments/:paymentId')
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('projectId', projectIdPipe) projectId: string,
    @Param('paymentId', paymentIdPipe) paymentId: string,
    @Body(new ZodValidationPipe(UpdatePaymentBody)) body: UpdatePaymentBodyInput,
  ) {
    return this.service.updatePayment(auth.tenantId, projectId, paymentId, body);
  }

  @RequirePermissions('payments.manage')
  @UseGuards(NotLiquidatedGuard)
  @Post('projects/:projectId/payments/:paymentId/void')
  @HttpCode(200)
  voidPayment(
    @CurrentAuth() auth: AuthContext,
    @Param('projectId', projectIdPipe) projectId: string,
    @Param('paymentId', paymentIdPipe) paymentId: string,
    @Body(new ZodValidationPipe(VoidPaymentBody)) body: VoidPaymentBodyInput,
  ) {
    return this.service.voidPayment(
      auth.tenantId,
      projectId,
      paymentId,
      auth.userId,
      body.reason,
    );
  }
}
