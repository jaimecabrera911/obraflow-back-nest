import { Body, Controller, Get, HttpCode, Param, Post, Res, StreamableFile, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { ZodValidationPipe } from '../common/validation/zod-validation.pipe.js';
import { UuidParamPipe } from '../designs/designs.dto.js';
import { ProjectScopeGuard } from '../projects/project-scope.guard.js';
import { AuthContext } from '../security/auth-context.js';
import { CurrentAuth, RequirePermissions } from '../security/decorators.js';
import { StatementBody, type StatementBodyInput } from './documents.schemas.js';
import { DocumentsService, type PdfFile } from './documents.service.js';

function send(res: Response, file: PdfFile): StreamableFile {
  res.set({
    'Content-Type': 'application/pdf',
    'Content-Disposition': `attachment; filename="${file.fileName}"`,
    'Content-Length': String(file.buffer.length),
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  return new StreamableFile(file.buffer, { type: 'application/pdf' });
}

const ID = (what: string) => new UuidParamPipe(`El ID ${what} debe ser un UUID válido`);

/** Documentos PDF generados con plantillas EJS (ver src/documents/templates). */
@Controller('documents')
export class DocumentsController {
  constructor(private readonly service: DocumentsService) {}

  // RN-001: la propuesta comercial lleva precios de venta.
  @RequirePermissions('budgets.view', 'budgets.margins.view')
  @Get('budgets/:id/proposal.pdf')
  async proposal(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ID('del presupuesto')) id: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    return send(res, await this.service.proposal(auth.tenantId, id));
  }

  // Mismas reglas de visibilidad que GET /crm/projects/:id/closeout. Sin costos ni saldos (RN-001).
  @RequirePermissions('projects.view')
  @UseGuards(ProjectScopeGuard)
  @Get('projects/:id/closeout.pdf')
  async closeoutCertificate(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ID('del proyecto')) id: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    return send(res, await this.service.closeoutCertificate(auth.tenantId, id));
  }

  @RequirePermissions('projects.view')
  @UseGuards(ProjectScopeGuard)
  @Get('projects/:id/delivery-acts/:actId.pdf')
  async deliveryAct(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ID('del proyecto')) id: string,
    @Param('actId', ID('del acta')) actId: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    return send(res, await this.service.deliveryAct(auth.tenantId, id, actId));
  }

  @RequirePermissions('projects.view')
  @Post('account-statement.pdf')
  @HttpCode(200)
  async statement(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(StatementBody)) body: StatementBodyInput,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    return send(res, await this.service.statement(auth.tenantId, body));
  }

  @RequirePermissions('designs.view')
  @Get('designs/:id/spaces/:spaceId/sheet.pdf')
  async designSheet(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ID('del diseño')) id: string,
    @Param('spaceId') spaceId: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    return send(res, await this.service.designSheet(auth.tenantId, id, spaceId));
  }
}
