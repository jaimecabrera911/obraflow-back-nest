import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
} from '@nestjs/common';
import { ZodValidationPipe } from '../common/validation/zod-validation.pipe.js';
import { AuthContext } from '../security/auth-context.js';
import { CurrentAuth, RequirePermissions } from '../security/decorators.js';
import {
  parseTaxId,
  SaveTaxRateBody,
  type SaveTaxRateBodyInput,
} from './taxes.schemas.js';
import { TaxesService } from './taxes.service.js';

const toInput = (b: SaveTaxRateBodyInput) => ({
  name: b.name,
  kind: b.kind,
  ratePercent: b.ratePercent,
  isActive: b.isActive ?? true,
});

/** Rutas bajo /api/v1/taxes. Reutiliza los permisos del catálogo. */
@Controller('taxes')
export class TaxesController {
  constructor(private readonly service: TaxesService) {}

  @RequirePermissions('catalog.view')
  @Get()
  async list(@CurrentAuth() auth: AuthContext) {
    return { data: await this.service.list(auth.tenantId) };
  }

  @RequirePermissions('catalog.manage')
  @Post()
  create(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(SaveTaxRateBody)) body: SaveTaxRateBodyInput,
  ) {
    return this.service.create(auth.tenantId, toInput(body));
  }

  @RequirePermissions('catalog.manage')
  @Put(':id')
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(SaveTaxRateBody)) body: SaveTaxRateBodyInput,
  ) {
    return this.service.update(auth.tenantId, parseTaxId(id), toInput(body));
  }

  @RequirePermissions('catalog.manage')
  @Delete(':id')
  @HttpCode(204)
  async remove(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
  ): Promise<void> {
    await this.service.delete(auth.tenantId, parseTaxId(id));
  }
}
