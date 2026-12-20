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
import { parseUuid } from '../common/http/helpers.js';
import { ZodValidationPipe } from '../common/validation/zod-validation.pipe.js';
import { CurrentAuth, RequirePermissions } from '../security/decorators.js';
import type { AuthContext } from '../security/auth-context.js';
import { SaveBankBody, type SaveBankBodyInput } from './banks.schemas.js';
import { BanksService } from './banks.service.js';

const parseBankId = (raw: string) => parseUuid(raw, 'El ID del banco debe ser un UUID válido');
const toInput = (body: SaveBankBodyInput) => ({
  name: body.name,
  isActive: body.isActive ?? true,
});

/** Catálogo de bancos del tenant. Reutiliza los permisos de Cobros. */
@Controller('banks')
export class BanksController {
  constructor(private readonly service: BanksService) {}

  @RequirePermissions('payments.view')
  @Get()
  async list(@CurrentAuth() auth: AuthContext) {
    return { data: await this.service.list(auth.tenantId) };
  }

  @RequirePermissions('payments.manage')
  @Post()
  create(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(SaveBankBody)) body: SaveBankBodyInput,
  ) {
    return this.service.create(auth.tenantId, toInput(body));
  }

  @RequirePermissions('payments.manage')
  @Put(':id')
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(SaveBankBody)) body: SaveBankBodyInput,
  ) {
    return this.service.update(auth.tenantId, parseBankId(id), toInput(body));
  }

  @RequirePermissions('payments.manage')
  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentAuth() auth: AuthContext, @Param('id') id: string): Promise<void> {
    await this.service.delete(auth.tenantId, parseBankId(id));
  }
}
