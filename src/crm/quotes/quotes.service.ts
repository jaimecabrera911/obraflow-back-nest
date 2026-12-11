import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../../config/config.js';
import { ApiError } from '../../common/http/api-error.js';
import { QuotesRepository } from './quotes.repository.js';
import {
  ALLOWED_QUOTE_TRANSITIONS,
  type CreateQuoteInput,
  type PricedQuoteItem,
  type QuoteHeader,
  type QuoteItemInput,
  type QuoteResponse,
  type UpdateQuoteInput,
} from './quotes.types.js';

/** Partidas con total de línea en centavos: round(quantity * unitPrice / 100), como PriceItems de Go. */
export function priceItems(
  items: readonly QuoteItemInput[],
): PricedQuoteItem[] {
  return items.map((item, i) => ({
    position: i + 1,
    category: item.category,
    description: item.description,
    unit: item.unit,
    quantity: item.quantity,
    unitPrice: item.unitPrice,
    totalPrice: Math.floor((item.quantity * item.unitPrice + 50) / 100),
  }));
}

/** Subtotal = suma de partidas; impuesto = round(subtotal * taxRate / 10000); total = subtotal + impuesto. */
export function buildQuoteHeader(
  code: string,
  currency: string,
  taxRate: number,
  validUntil: string | null,
  notes: string | null,
  items: readonly PricedQuoteItem[],
): QuoteHeader {
  const subtotal = items.reduce((sum, item) => sum + item.totalPrice, 0);
  const taxAmount = Math.floor((subtotal * taxRate + 5000) / 10000);
  return {
    code,
    currency,
    taxRate,
    subtotal,
    taxAmount,
    total: subtotal + taxAmount,
    validUntil,
    notes,
  };
}

function transitionError(from: string, to: string): ApiError {
  return new ApiError(
    409,
    'QUOTE_INVALID_STATUS_TRANSITION',
    `No se puede pasar una cotización de ${from} a ${to}`,
  );
}

function notEditableError(): ApiError {
  return new ApiError(
    409,
    'QUOTE_NOT_EDITABLE',
    'La cotización no es editable en su estado actual',
  );
}

/** Equivale a QuotesService (internal/crm/quotes.go). */
@Injectable()
export class QuotesService {
  constructor(
    private readonly repo: QuotesRepository,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async listQuotes(tenantId: string, dealId: string): Promise<QuoteResponse[]> {
    await this.assertDeal(dealId, tenantId);
    return this.repo.listQuotesByDeal(dealId, tenantId);
  }

  async getQuote(tenantId: string, id: string): Promise<QuoteResponse> {
    const quote = await this.repo.findQuoteById(id, tenantId);
    if (!quote) {
      throw new ApiError(404, 'NOT_FOUND', 'La cotización no existe');
    }
    return quote;
  }

  async createQuote(
    tenantId: string,
    dealId: string,
    input: CreateQuoteInput,
  ): Promise<QuoteResponse> {
    await this.assertDeal(dealId, tenantId);

    const items = priceItems(input.items);
    const header = buildQuoteHeader(
      input.code,
      input.currency ?? this.config.defaultCurrency,
      input.taxRate ?? 0,
      input.validUntil ?? null,
      input.notes ?? null,
      items,
    );

    const id = await this.repo.createQuote(tenantId, dealId, header, items);
    return this.getQuote(tenantId, id);
  }

  async updateQuote(
    tenantId: string,
    id: string,
    input: UpdateQuoteInput,
  ): Promise<QuoteResponse> {
    const current = await this.getQuote(tenantId, id);
    if (current.status !== 'draft') throw notEditableError();

    // Sin partidas nuevas se reprecian las actuales (cantidades y precios guardados).
    const rawItems: QuoteItemInput[] =
      input.items ??
      current.items.map((item) => ({
        category: item.category,
        description: item.description,
        unit: item.unit,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
      }));
    const items = priceItems(rawItems);

    const header = buildQuoteHeader(
      input.code ?? current.code,
      input.currency ?? current.currency,
      input.taxRate ?? current.taxRate,
      input.validUntil !== undefined ? input.validUntil : current.validUntil,
      input.notes !== undefined ? input.notes : current.notes,
      items,
    );

    const updated = await this.repo.updateDraftQuote(
      id,
      tenantId,
      header,
      items,
    );
    if (!updated) throw notEditableError();
    return this.getQuote(tenantId, id);
  }

  async changeStatus(
    tenantId: string,
    id: string,
    to: string,
  ): Promise<QuoteResponse> {
    const current = await this.getQuote(tenantId, id);
    const from = current.status;
    if (!(ALLOWED_QUOTE_TRANSITIONS[from] ?? []).includes(to)) {
      throw transitionError(from, to);
    }

    const changed = await this.repo.changeStatus(id, tenantId, from, to);
    if (!changed) throw transitionError(from, to);
    return this.getQuote(tenantId, id);
  }

  private async assertDeal(dealId: string, tenantId: string): Promise<void> {
    const exists = await this.repo.dealExistsForTenant(dealId, tenantId);
    if (!exists) {
      throw new ApiError(404, 'NOT_FOUND', 'El trato no existe');
    }
  }
}
