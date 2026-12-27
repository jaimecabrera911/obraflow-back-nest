import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import type { z } from 'zod';
import { ZodValidationPipe } from '../common/validation/zod-validation.pipe.js';
import { UuidParamPipe } from '../projects/projects.validation.js';
import type { AuthContext } from '../security/auth-context.js';
import { CurrentAuth, RequireAnyPermissions, RequirePermissions } from '../security/decorators.js';
import {
  CreateBankAccountBody,
  CreatePaymentMethodBody,
  UpdateBankAccountBody,
  UpdatePaymentMethodBody,
} from './treasury.schemas.js';
import { TreasuryService } from './treasury.service.js';

const methodId = new UuidParamPipe('El ID del medio de pago debe ser un UUID válido');
const accountId = new UuidParamPipe('El ID de la cuenta debe ser un UUID válido');
const supplierId = new UuidParamPipe('El ID del proveedor debe ser un UUID válido');

@Controller()
export class TreasuryController {
  constructor(private readonly service: TreasuryService) {}

  /** Lo lee quien registra abonos, gastos o proveedores; los inactivos, solo tesorería. */
  @RequireAnyPermissions('treasury.manage', 'payments.view', 'payments.manage', 'costing.view', 'suppliers.manage')
  @Get('payment-methods')
  async listMethods(@CurrentAuth() auth: AuthContext) {
    const methods = await this.service.listMethods(auth.tenantId);
    return { data: auth.hasPermission('treasury.manage') ? methods : methods.filter((m) => m.isActive) };
  }

  @RequirePermissions('treasury.manage')
  @Post('payment-methods')
  createMethod(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(CreatePaymentMethodBody)) body: z.infer<typeof CreatePaymentMethodBody>,
  ) {
    return this.service.createMethod(auth.tenantId, body);
  }

  @RequirePermissions('treasury.manage')
  @Patch('payment-methods/:id')
  updateMethod(
    @CurrentAuth() auth: AuthContext,
    @Param('id', methodId) id: string,
    @Body(new ZodValidationPipe(UpdatePaymentMethodBody)) body: z.infer<typeof UpdatePaymentMethodBody>,
  ) {
    return this.service.updateMethod(auth.tenantId, id, body);
  }

  @RequirePermissions('treasury.manage')
  @Delete('payment-methods/:id')
  @HttpCode(204)
  async deleteMethod(@CurrentAuth() auth: AuthContext, @Param('id', methodId) id: string): Promise<void> {
    await this.service.deleteMethod(auth.tenantId, id);
  }

  @RequireAnyPermissions('payments.view', 'treasury.manage')
  @Get('bank-accounts')
  async listCompany(@CurrentAuth() auth: AuthContext) {
    return { data: await this.service.listAccounts(auth.tenantId, null) };
  }

  @RequirePermissions('treasury.manage')
  @Post('bank-accounts')
  createCompany(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(CreateBankAccountBody)) body: z.infer<typeof CreateBankAccountBody>,
  ) {
    return this.service.createAccount(auth.tenantId, null, body);
  }

  @RequirePermissions('treasury.manage')
  @Patch('bank-accounts/:accountId')
  updateCompany(
    @CurrentAuth() auth: AuthContext,
    @Param('accountId', accountId) id: string,
    @Body(new ZodValidationPipe(UpdateBankAccountBody)) body: z.infer<typeof UpdateBankAccountBody>,
  ) {
    return this.service.updateAccount(auth.tenantId, null, id, body);
  }

  @RequirePermissions('treasury.manage')
  @Delete('bank-accounts/:accountId')
  @HttpCode(204)
  async deleteCompany(@CurrentAuth() auth: AuthContext, @Param('accountId', accountId) id: string): Promise<void> {
    await this.service.deleteAccount(auth.tenantId, null, id);
  }

  // Las cuentas de proveedor son datos financieros suyos: las ve y gestiona quien gestiona proveedores.
  @RequirePermissions('suppliers.manage')
  @Get('suppliers/:id/bank-accounts')
  async listSupplier(@CurrentAuth() auth: AuthContext, @Param('id', supplierId) owner: string) {
    return { data: await this.service.listAccounts(auth.tenantId, owner) };
  }

  @RequirePermissions('suppliers.manage')
  @Post('suppliers/:id/bank-accounts')
  createSupplier(
    @CurrentAuth() auth: AuthContext,
    @Param('id', supplierId) owner: string,
    @Body(new ZodValidationPipe(CreateBankAccountBody)) body: z.infer<typeof CreateBankAccountBody>,
  ) {
    return this.service.createAccount(auth.tenantId, owner, body);
  }

  @RequirePermissions('suppliers.manage')
  @Patch('suppliers/:id/bank-accounts/:accountId')
  updateSupplier(
    @CurrentAuth() auth: AuthContext,
    @Param('id', supplierId) owner: string,
    @Param('accountId', accountId) id: string,
    @Body(new ZodValidationPipe(UpdateBankAccountBody)) body: z.infer<typeof UpdateBankAccountBody>,
  ) {
    return this.service.updateAccount(auth.tenantId, owner, id, body);
  }

  @RequirePermissions('suppliers.manage')
  @Delete('suppliers/:id/bank-accounts/:accountId')
  @HttpCode(204)
  async deleteSupplier(
    @CurrentAuth() auth: AuthContext,
    @Param('id', supplierId) owner: string,
    @Param('accountId', accountId) id: string,
  ): Promise<void> {
    await this.service.deleteAccount(auth.tenantId, owner, id);
  }
}
