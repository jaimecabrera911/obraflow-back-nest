import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Res,
  UploadedFile,
  UseInterceptors,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { parseUuid } from '../common/http/helpers.js';
import { validationError } from '../common/http/api-error.js';
import { ProjectScopeGuard } from '../projects/project-scope.guard.js';
import { CurrentAuth, RequirePermissions } from '../security/decorators.js';
import type { AuthContext } from '../security/auth-context.js';
import {
  ApproveBody,
  ChangeOrderBody,
  CreateChapterBody,
  ExpenseBody,
  decodeBody,
} from './costing.schemas.js';
import { CostingService } from './costing.service.js';
import {
  detectReceiptMime,
  ExpenseReceiptUploadInterceptor,
  type UploadedReceipt,
} from './expense-receipt.js';

const MSG_PROJECT_ID = 'El ID del proyecto debe ser un UUID válido';
const MSG_EXPENSE_ID = 'El ID del gasto debe ser un UUID válido';
const MSG_RECEIPT_ID = 'El ID del comprobante debe ser un UUID válido';
const MSG_CHANGE_ORDER_ID =
  'El ID de la orden de cambio debe ser un UUID válido';

@UseGuards(ProjectScopeGuard)
@Controller('crm/projects/:id')
export class CostingController {
  constructor(private readonly service: CostingService) {}

  @RequirePermissions('costing.view')
  @Get('costing')
  getCosting(@CurrentAuth() auth: AuthContext, @Param('id') id: string) {
    const projectId = parseUuid(id, MSG_PROJECT_ID);
    return this.service.getProjectCosting(auth.tenantId, projectId);
  }

  @RequirePermissions('costing.manage')
  @Post('chapters')
  createChapter(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body() raw: unknown,
  ) {
    const projectId = parseUuid(id, MSG_PROJECT_ID);
    const body = decodeBody(CreateChapterBody, raw);
    return this.service.createChapter(auth.tenantId, projectId, body);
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
    );
  }

  @RequirePermissions('costing.manage')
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
    return this.service.updateExpense(auth.tenantId, projectId, expId, body);
  }

  @RequirePermissions('costing.manage')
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

  // Go exige projects.view para subir comprobantes. Se mantiene.
  @RequirePermissions('costing.view')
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
          message: 'La imagen del comprobante es obligatoria (RN-003)',
        },
      ]);
    }
    if (file.size === 0) {
      throw validationError('Datos inválidos', [
        { path: 'file', message: 'La imagen está vacía' },
      ]);
    }
    const mime = detectReceiptMime(file.buffer);
    if (!mime) {
      throw validationError('Datos inválidos', [
        { path: 'file', message: 'Formato no válido; solo JPEG, PNG o WebP' },
      ]);
    }
    return this.service.uploadExpenseReceipt(
      auth.tenantId,
      projectId,
      auth.userId,
      mime,
      file.buffer,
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
    );
    res.set({
      'Content-Type': file.contentType,
      'Content-Length': String(file.data.length),
      'Cache-Control': 'private, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
    });
    // end() en vez de send(): sin ETag, como el Go.
    res.status(200).end(file.data);
  }

  @RequirePermissions('costing.manage')
  @Post('change-orders')
  createChangeOrder(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body() raw: unknown,
  ) {
    const projectId = parseUuid(id, MSG_PROJECT_ID);
    const body = decodeBody(ChangeOrderBody, raw);
    return this.service.createChangeOrder(
      auth.tenantId,
      projectId,
      auth.userId,
      body,
    );
  }

  @RequirePermissions('costing.manage')
  @Post('change-orders/:changeOrderId/approve')
  @HttpCode(200)
  approveChangeOrder(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Param('changeOrderId') changeOrderId: string,
    @Body() raw: unknown,
  ) {
    const projectId = parseUuid(id, MSG_PROJECT_ID);
    const coId = parseUuid(changeOrderId, MSG_CHANGE_ORDER_ID);
    // Go ignora los errores de decode aquí: una firma inválida se trata como ausente.
    const parsed = ApproveBody.safeParse(raw ?? {});
    const signature = parsed.success ? parsed.data.clientSignature : null;
    return this.service.updateChangeOrderStatus(
      auth.tenantId,
      projectId,
      coId,
      'approved',
      signature,
    );
  }

  @RequirePermissions('costing.manage')
  @Post('change-orders/:changeOrderId/reject')
  @HttpCode(200)
  rejectChangeOrder(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Param('changeOrderId') changeOrderId: string,
  ) {
    const projectId = parseUuid(id, MSG_PROJECT_ID);
    const coId = parseUuid(changeOrderId, MSG_CHANGE_ORDER_ID);
    return this.service.updateChangeOrderStatus(
      auth.tenantId,
      projectId,
      coId,
      'rejected',
      null,
    );
  }
}
