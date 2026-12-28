import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Req,
  Res,
  UploadedFile,
  UseInterceptors,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import { ZodValidationPipe } from '../common/validation/zod-validation.pipe.js';
import type { Response } from 'express';
import { parseUuid } from '../common/http/helpers.js';
import { validationError } from '../common/http/api-error.js';
import { ChangeRequestOpenGuard, ExpenseOpenGuard, NotLiquidatedGuard } from '../projects/project-open.js';
import { ProjectScopeGuard } from '../projects/project-scope.guard.js';
import { CurrentAuth, RequirePermissions } from '../security/decorators.js';
import type { AuthContext } from '../security/auth-context.js';
import {
  ChangeOrderBody,
  CreateChapterBody,
  ExpenseBody,
  decodeBody,
} from './costing.schemas.js';
import { forViewer } from '../security/margin-redaction.js';
import type { Request } from 'express';
import { InternalApprovalBody } from '../portal/portal.schemas.js';
import { clientIp } from '../ratelimit/client-key.js';
import { redactChangeOrder, redactChapter, redactCosting } from './costing.redaction.js';
import { CostingService } from './costing.service.js';
import {
  cleanFileName,
  detectReceiptMime,
  exceedsImageLimit,
  ExpenseReceiptUploadInterceptor,
  type UploadedReceipt,
} from './expense-receipt.js';

const ChangeRequestBody = z.object({
  title: z.string().trim().min(1, 'El título de la orden de cambio es obligatorio').max(200),
  description: z.string().trim().max(2000).default(''),
});
const QuoteBody = z.object({
  costAmount: z.number().finite().min(0, 'El costo estimado no puede ser negativo'),
  saleAmount: z.number().finite().positive('El valor de venta al cliente debe ser mayor a cero'),
  chapterId: z.string().nullish(),
});

/** Sin costing.manage cada quien ve solo sus gastos y comprobantes. */
const ownOnly = (auth: AuthContext) => (auth.hasPermission('costing.manage') ? undefined : auth.userId);

const MSG_PROJECT_ID = 'El ID del proyecto debe ser un UUID válido';
const MSG_EXPENSE_ID = 'El ID del gasto debe ser un UUID válido';
const MSG_RECEIPT_ID = 'El ID del comprobante debe ser un UUID válido';
const MSG_CHANGE_ORDER_ID =
  'El ID de la orden de cambio debe ser un UUID válido';

// Aprobar admite no enviar cuerpo.
const ReviewBody = z.strictObject({ reason: z.string().max(1000, 'El motivo admite máximo 1000 caracteres').optional() });

@UseGuards(ProjectScopeGuard)
@Controller('crm/projects/:id')
export class CostingController {
  constructor(private readonly service: CostingService) {}

  @RequirePermissions('costing.view')
  @Get('costing')
  async getCosting(@CurrentAuth() auth: AuthContext, @Param('id') id: string) {
    const projectId = parseUuid(id, MSG_PROJECT_ID);
    const costing = await this.service.getProjectCosting(auth.tenantId, projectId, ownOnly(auth));
    return forViewer(auth, costing, redactCosting);
  }

  @RequirePermissions('costing.manage')
  @Post('chapters')
  async createChapter(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body() raw: unknown,
  ) {
    const projectId = parseUuid(id, MSG_PROJECT_ID);
    const body = decodeBody(CreateChapterBody, raw);
    const chapter = await this.service.createChapter(auth.tenantId, projectId, body);
    return forViewer(auth, chapter, redactChapter);
  }

  // Go exige projects.view para crear gastos (no projects.create). Se mantiene.
  @RequirePermissions('costing.view')
  @Post('expenses')
  createExpense(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body() raw: unknown,
  ) {
    const projectId = parseUuid(id, MSG_PROJECT_ID);
    const body = decodeBody(ExpenseBody, raw);
    return this.service.createExpense(
      auth.tenantId,
      projectId,
      auth.userId,
      body,
      auth.hasPermission('projects.manage'),
      !auth.hasPermission('costing.manage'),
    );
  }

  // Sin costing.manage solo se corrige un gasto propio pendiente o rechazado (lo decide el servicio).
  @RequirePermissions('costing.view')
  @Put('expenses/:expenseId')
  async updateExpense(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Param('expenseId') expenseId: string,
    @Body() raw: unknown,
  ) {
    const projectId = parseUuid(id, MSG_PROJECT_ID);
    const expId = parseUuid(expenseId, MSG_EXPENSE_ID);
    const body = decodeBody(ExpenseBody, raw);
    return this.service.updateExpense(auth.tenantId, projectId, expId, body, {
      userId: auth.userId,
      ownerOnly: !auth.hasPermission('costing.manage'),
      isProjectManager: auth.hasPermission('projects.manage'),
    });
  }

  @RequirePermissions('costing.manage')
  @UseGuards(NotLiquidatedGuard)
  @Delete('expenses/:expenseId')
  @HttpCode(204)
  async deleteExpense(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Param('expenseId') expenseId: string,
  ): Promise<void> {
    const projectId = parseUuid(id, MSG_PROJECT_ID);
    const expId = parseUuid(expenseId, MSG_EXPENSE_ID);
    await this.service.deleteExpense(auth.tenantId, projectId, expId);
  }

  @RequirePermissions('costing.manage')
  @Post('expenses/:expenseId/approve')
  @HttpCode(200)
  approveExpense(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Param('expenseId') expenseId: string,
    @Body(new ZodValidationPipe(ReviewBody, { allowEmptyBody: true })) body?: z.infer<typeof ReviewBody>,
  ) {
    return this.reviewExpense(auth, id, expenseId, 'approved', body?.reason);
  }

  @RequirePermissions('costing.manage')
  @Post('expenses/:expenseId/reject')
  @HttpCode(200)
  rejectExpense(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Param('expenseId') expenseId: string,
    @Body(new ZodValidationPipe(ReviewBody, { allowEmptyBody: true })) body?: z.infer<typeof ReviewBody>,
  ) {
    return this.reviewExpense(auth, id, expenseId, 'rejected', body?.reason);
  }

  private reviewExpense(
    auth: AuthContext,
    id: string,
    expenseId: string,
    status: 'approved' | 'rejected',
    reason?: string,
  ) {
    const projectId = parseUuid(id, MSG_PROJECT_ID);
    const expId = parseUuid(expenseId, MSG_EXPENSE_ID);
    return this.service.reviewExpense(auth.tenantId, projectId, expId, status, auth.userId, reason);
  }

  @RequirePermissions('costing.view')
  @UseGuards(ChangeRequestOpenGuard)
  @Post('change-orders/request')
  async requestChangeOrder(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(ChangeRequestBody)) body: z.infer<typeof ChangeRequestBody>,
  ) {
    const projectId = parseUuid(id, MSG_PROJECT_ID);
    const changeOrder = await this.service.requestChangeOrder(auth.tenantId, projectId, auth.userId, body);
    return forViewer(auth, changeOrder, redactChangeOrder);
  }

  @RequirePermissions('costing.manage')
  @UseGuards(NotLiquidatedGuard)
  @Put('change-orders/:changeOrderId/quote')
  async quoteChangeOrder(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Param('changeOrderId') changeOrderId: string,
    @Body(new ZodValidationPipe(QuoteBody)) body: z.infer<typeof QuoteBody>,
  ) {
    const projectId = parseUuid(id, MSG_PROJECT_ID);
    const coId = parseUuid(changeOrderId, MSG_CHANGE_ORDER_ID);
    const changeOrder = await this.service.quoteChangeOrder(auth.tenantId, projectId, coId, body);
    return forViewer(auth, changeOrder, redactChangeOrder);
  }

  // Go exige projects.view para subir comprobantes. Se mantiene.
  @RequirePermissions('costing.view')
  @UseGuards(ExpenseOpenGuard)
  @Post('expense-receipts')
  @UseInterceptors(ExpenseReceiptUploadInterceptor)
  uploadExpenseReceipt(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @UploadedFile() file: UploadedReceipt | undefined,
  ) {
    const projectId = parseUuid(id, MSG_PROJECT_ID);
    if (!file) {
      throw validationError('Datos inválidos', [
        {
          path: 'file',
          message: 'El archivo del comprobante es obligatorio (RN-003)',
        },
      ]);
    }
    if (file.size === 0) {
      throw validationError('Datos inválidos', [
        { path: 'file', message: 'El archivo está vacío' },
      ]);
    }
    const mime = detectReceiptMime(file.buffer);
    if (!mime) {
      throw validationError('Datos inválidos', [
        { path: 'file', message: 'Formato no válido; solo JPEG, PNG, WebP o PDF' },
      ]);
    }
    if (exceedsImageLimit(mime, file.size)) {
      throw validationError('Datos inválidos', [{ path: 'file', message: 'La imagen no puede superar 2 MB' }]);
    }
    return this.service.uploadExpenseReceipt(
      auth.tenantId,
      projectId,
      auth.userId,
      mime,
      file.buffer,
      cleanFileName(file.originalname, mime),
    );
  }

  @RequirePermissions('costing.view')
  @Get('expense-receipts/:receiptId/file')
  async getExpenseReceiptFile(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Param('receiptId') receiptId: string,
    @Res() res: Response,
  ): Promise<void> {
    const projectId = parseUuid(id, MSG_PROJECT_ID);
    const recId = parseUuid(receiptId, MSG_RECEIPT_ID);
    const file = await this.service.getExpenseReceiptFile(
      auth.tenantId,
      projectId,
      recId,
      ownOnly(auth),
    );
    res.set({
      'Content-Type': file.contentType,
      'Content-Length': String(file.data.length),
      'Cache-Control': 'private, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
      // Un PDF puede traer contenido activo: se descarga, nunca se muestra en el origen de la API.
      'Content-Disposition': `${file.contentType === 'application/pdf' ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
    });
    // end() en vez de send(): sin ETag, como el Go.
    res.status(200).end(file.data);
  }

  @RequirePermissions('costing.manage')
  @UseGuards(NotLiquidatedGuard)
  @Post('change-orders')
  async createChangeOrder(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body() raw: unknown,
  ) {
    const projectId = parseUuid(id, MSG_PROJECT_ID);
    const body = decodeBody(ChangeOrderBody, raw);
    const changeOrder = await this.service.createChangeOrder(
      auth.tenantId,
      projectId,
      auth.userId,
      body,
    );
    return forViewer(auth, changeOrder, redactChangeOrder);
  }

  @RequirePermissions('costing.manage')
  @UseGuards(NotLiquidatedGuard)
  @Post('change-orders/:changeOrderId/approve')
  @HttpCode(200)
  async approveChangeOrder(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Param('changeOrderId') changeOrderId: string,
    @Body() raw: unknown,
    @Req() req: Request,
  ) {
    const projectId = parseUuid(id, MSG_PROJECT_ID);
    const coId = parseUuid(changeOrderId, MSG_CHANGE_ORDER_ID);
    const parsed = InternalApprovalBody.safeParse(raw ?? {});
    const signature = parsed.success
      ? {
          signerName: parsed.data.signerName,
          signerIdNumber: parsed.data.signerIdNumber,
          signaturePng: parsed.data.clientSignature,
          ip: clientIp(req).slice(0, 64),
          userAgent: String(req.headers['user-agent'] ?? '').slice(0, 500),
        }
      : null;
    const changeOrder = await this.service.updateChangeOrderStatus(
      auth.tenantId,
      projectId,
      coId,
      'approved',
      signature,
    );
    return forViewer(auth, changeOrder, redactChangeOrder);
  }

  @RequirePermissions('costing.manage')
  @UseGuards(NotLiquidatedGuard)
  @Post('change-orders/:changeOrderId/reject')
  @HttpCode(200)
  async rejectChangeOrder(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Param('changeOrderId') changeOrderId: string,
  ) {
    const projectId = parseUuid(id, MSG_PROJECT_ID);
    const coId = parseUuid(changeOrderId, MSG_CHANGE_ORDER_ID);
    const changeOrder = await this.service.updateChangeOrderStatus(
      auth.tenantId,
      projectId,
      coId,
      'rejected',
      null,
    );
    return forViewer(auth, changeOrder, redactChangeOrder);
  }
}
