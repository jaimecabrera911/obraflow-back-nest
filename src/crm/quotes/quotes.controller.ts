import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { ZodValidationPipe } from '../../common/validation/zod-validation.pipe.js';
import type { AuthContext } from '../../security/auth-context.js';
import { CurrentAuth, RequirePermissions } from '../../security/decorators.js';
import { UuidParamPipe } from '../shared/validation.js';
import {
  changeQuoteStatusSchema,
  createQuoteSchema,
  QUOTE_MESSAGES,
  toCreateQuoteInput,
  toUpdateQuoteInput,
  updateQuoteSchema,
  type ChangeQuoteStatusBody,
  type CreateQuoteBody,
  type UpdateQuoteBody,
} from './quotes.schemas.js';
import { QuotesService } from './quotes.service.js';

/** Rutas de cotizaciones (internal/crm/quotes.go, RegisterRoutes). Todas exigen permisos; ninguna es pública. */
@Controller('crm')
export class QuotesController {
  constructor(private readonly quotes: QuotesService) {}

  @RequirePermissions('crm.quotes.view')
  @Get('deals/:dealId/quotes')
  async listQuotes(
    @Param('dealId', new UuidParamPipe(QUOTE_MESSAGES.dealId)) dealId: string,
    @CurrentAuth() auth: AuthContext,
  ) {
    return { data: await this.quotes.listQuotes(auth.tenantId, dealId) };
  }

  /** 201 por defecto de Nest (Go: httpx.WriteJSON 201). */
  @RequirePermissions('crm.quotes.manage')
  @Post('deals/:dealId/quotes')
  createQuote(
    @Param('dealId', new UuidParamPipe(QUOTE_MESSAGES.dealId)) dealId: string,
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(createQuoteSchema)) body: CreateQuoteBody,
  ) {
    return this.quotes.createQuote(
      auth.tenantId,
      dealId,
      toCreateQuoteInput(body),
    );
  }

  @RequirePermissions('crm.quotes.view')
  @Get('quotes/:id')
  getQuote(
    @Param('id', new UuidParamPipe(QUOTE_MESSAGES.id)) id: string,
    @CurrentAuth() auth: AuthContext,
  ) {
    return this.quotes.getQuote(auth.tenantId, id);
  }

  @RequirePermissions('crm.quotes.manage')
  @Patch('quotes/:id')
  updateQuote(
    @Param('id', new UuidParamPipe(QUOTE_MESSAGES.id)) id: string,
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(updateQuoteSchema)) body: UpdateQuoteBody,
  ) {
    return this.quotes.updateQuote(auth.tenantId, id, toUpdateQuoteInput(body));
  }

  @RequirePermissions('crm.quotes.manage')
  @Post('quotes/:id/status')
  @HttpCode(200)
  changeStatus(
    @Param('id', new UuidParamPipe(QUOTE_MESSAGES.id)) id: string,
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(changeQuoteStatusSchema))
    body: ChangeQuoteStatusBody,
  ) {
    return this.quotes.changeStatus(auth.tenantId, id, body.status);
  }
}
