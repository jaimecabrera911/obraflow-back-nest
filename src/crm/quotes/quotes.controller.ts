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
import { ApiError } from '../../common/http/api-error.js';
import { canViewMargins, forViewer } from '../../security/margin-redaction.js';
import { redactQuote } from '../shared/redaction.js';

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
    const data = await this.quotes.listQuotes(auth.tenantId, dealId);
    return { data: canViewMargins(auth) ? data : data.map(redactQuote) };
  }

  /** 201 por defecto de Nest (Go: httpx.WriteJSON 201). */
  @RequirePermissions('crm.quotes.manage')
  @Post('deals/:dealId/quotes')
  async createQuote(
    @Param('dealId', new UuidParamPipe(QUOTE_MESSAGES.dealId)) dealId: string,
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(createQuoteSchema)) body: CreateQuoteBody,
  ) {
    const quote = await this.quotes.createQuote(
      auth.tenantId,
      dealId,
      toCreateQuoteInput(body),
    );
    return forViewer(auth, quote, redactQuote);
  }

  @RequirePermissions('crm.quotes.view')
  @Get('quotes/:id')
  async getQuote(
    @Param('id', new UuidParamPipe(QUOTE_MESSAGES.id)) id: string,
    @CurrentAuth() auth: AuthContext,
  ) {
    return forViewer(auth, await this.quotes.getQuote(auth.tenantId, id), redactQuote);
  }

  @RequirePermissions('crm.quotes.manage')
  @Patch('quotes/:id')
  async updateQuote(
    @Param('id', new UuidParamPipe(QUOTE_MESSAGES.id)) id: string,
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(updateQuoteSchema)) body: UpdateQuoteBody,
  ) {
    const input = toUpdateQuoteInput(body);
    // RN-001: quien recibe los precios en 0 no puede reescribir las partidas.
    if (input.items && !canViewMargins(auth)) {
      throw new ApiError(403, 'FORBIDDEN', 'No tienes permiso para modificar precios de la cotización');
    }
    return forViewer(auth, await this.quotes.updateQuote(auth.tenantId, id, input), redactQuote);
  }

  @RequirePermissions('crm.quotes.manage')
  @Post('quotes/:id/status')
  @HttpCode(200)
  async changeStatus(
    @Param('id', new UuidParamPipe(QUOTE_MESSAGES.id)) id: string,
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(changeQuoteStatusSchema))
    body: ChangeQuoteStatusBody,
  ) {
    return forViewer(auth, await this.quotes.changeStatus(auth.tenantId, id, body.status), redactQuote);
  }
}
