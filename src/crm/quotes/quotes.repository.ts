import { Injectable } from '@nestjs/common';
import { ApiError } from '../../common/http/api-error.js';
import { isoUtc, isUniqueViolation } from '../../common/http/helpers.js';
import { DatabaseService } from '../../database/database.service.js';
import type {
  PricedQuoteItem,
  QuoteHeader,
  QuoteItemResponse,
  QuoteResponse,
} from './quotes.types.js';

interface QuoteRow {
  id: string;
  deal_id: string;
  code: string;
  status: string;
  currency: string;
  tax_rate: number;
  subtotal: number;
  tax_amount: number;
  total: number;
  valid_until: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

interface QuoteItemRow {
  id: string;
  quote_id: string;
  position: number;
  category: string;
  description: string;
  unit: string;
  quantity: number;
  unit_price: number;
  total_price: number;
}

const QUOTE_COLUMNS = `id, deal_id, code, status, currency, tax_rate, subtotal, tax_amount, total, valid_until, notes, created_at, updated_at`;

function toQuote(row: QuoteRow): QuoteResponse {
  return {
    id: row.id,
    dealId: row.deal_id,
    code: row.code,
    status: row.status,
    currency: row.currency,
    taxRate: row.tax_rate,
    subtotal: row.subtotal,
    taxAmount: row.tax_amount,
    total: row.total,
    validUntil: isoUtc(row.valid_until),
    notes: row.notes,
    items: [],
    createdAt: isoUtc(row.created_at),
    updatedAt: isoUtc(row.updated_at),
  };
}

function codeAlreadyExists(): ApiError {
  return new ApiError(
    409,
    'QUOTE_CODE_ALREADY_EXISTS',
    'Ya existe una cotización con ese código',
  );
}

/** Equivale a PGQuotesRepository (internal/crm/quotes.go). */
@Injectable()
export class QuotesRepository {
  constructor(private readonly db: DatabaseService) {}

  async dealExistsForTenant(
    dealId: string,
    tenantId: string,
  ): Promise<boolean> {
    const { rows } = await this.db.query<{ exists: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM crm_deals WHERE id = $1 AND tenant_id = $2)`,
      [dealId, tenantId],
    );
    return rows[0].exists;
  }

  async listQuotesByDeal(
    dealId: string,
    tenantId: string,
  ): Promise<QuoteResponse[]> {
    const { rows } = await this.db.query<QuoteRow>(
      `SELECT ${QUOTE_COLUMNS} FROM crm_quotes
			WHERE deal_id = $1 AND tenant_id = $2
			ORDER BY created_at ASC`,
      [dealId, tenantId],
    );
    return this.attachItems(rows.map(toQuote));
  }

  async findQuoteById(
    id: string,
    tenantId: string,
  ): Promise<QuoteResponse | null> {
    const { rows } = await this.db.query<QuoteRow>(
      `SELECT ${QUOTE_COLUMNS} FROM crm_quotes WHERE id = $1 AND tenant_id = $2`,
      [id, tenantId],
    );
    const row = rows[0];
    if (!row) return null;
    const [quote] = await this.attachItems([toQuote(row)]);
    return quote;
  }

  /** Inserta cabecera y partidas en una transacción. Devuelve el id de la cotización. */
  createQuote(
    tenantId: string,
    dealId: string,
    header: QuoteHeader,
    items: PricedQuoteItem[],
  ): Promise<string> {
    return this.db.transaction(async (tx) => {
      let quoteId: string;
      try {
        const { rows } = await tx.query<{ id: string }>(
          `INSERT INTO crm_quotes (tenant_id, deal_id, code, currency, tax_rate, subtotal, tax_amount, total, valid_until, notes)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
			RETURNING id`,
          [
            tenantId,
            dealId,
            header.code,
            header.currency,
            header.taxRate,
            header.subtotal,
            header.taxAmount,
            header.total,
            header.validUntil,
            header.notes,
          ],
        );
        quoteId = rows[0].id;
      } catch (err) {
        if (isUniqueViolation(err)) throw codeAlreadyExists();
        throw err;
      }

      for (const item of items) {
        await tx.query(
          `INSERT INTO crm_quote_items (quote_id, position, category, description, unit, quantity, unit_price, total_price)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [
            quoteId,
            item.position,
            item.category,
            item.description,
            item.unit,
            item.quantity,
            item.unitPrice,
            item.totalPrice,
          ],
        );
      }
      return quoteId;
    });
  }

  /** Solo actualiza si la cotización sigue en draft. false = no encontrada o no editable. */
  updateDraftQuote(
    id: string,
    tenantId: string,
    header: QuoteHeader,
    items: PricedQuoteItem[],
  ): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      try {
        const { rows } = await tx.query<{ id: string }>(
          `UPDATE crm_quotes
			SET code = $1, currency = $2, tax_rate = $3, subtotal = $4, tax_amount = $5, total = $6,
			    valid_until = $7, notes = $8, updated_at = $9
			WHERE id = $10 AND tenant_id = $11 AND status = 'draft'
			RETURNING id`,
          [
            header.code,
            header.currency,
            header.taxRate,
            header.subtotal,
            header.taxAmount,
            header.total,
            header.validUntil,
            header.notes,
            new Date(),
            id,
            tenantId,
          ],
        );
        if (rows.length === 0) return false;
      } catch (err) {
        if (isUniqueViolation(err)) throw codeAlreadyExists();
        throw err;
      }

      await tx.query(`DELETE FROM crm_quote_items WHERE quote_id = $1`, [id]);
      for (const item of items) {
        await tx.query(
          `INSERT INTO crm_quote_items (quote_id, position, category, description, unit, quantity, unit_price, total_price)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [
            id,
            item.position,
            item.category,
            item.description,
            item.unit,
            item.quantity,
            item.unitPrice,
            item.totalPrice,
          ],
        );
      }
      return true;
    });
  }

  /**
   * Cambia el estado solo si el actual es `from`. Si pasa a approved, copia el total
   * a crm_deals.estimated_value (mismo tenant), todo en una transacción.
   */
  changeStatus(
    id: string,
    tenantId: string,
    from: string,
    to: string,
  ): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const now = new Date();
      const { rows } = await tx.query<{ deal_id: string; total: number }>(
        `UPDATE crm_quotes SET status = $1, updated_at = $2
			WHERE id = $3 AND tenant_id = $4 AND status = $5
			RETURNING deal_id, total`,
        [to, now, id, tenantId, from],
      );
      const row = rows[0];
      if (!row) return false;

      if (to === 'approved') {
        await tx.query(
          `UPDATE crm_deals SET estimated_value = $1, updated_at = $2
			WHERE id = $3 AND tenant_id = $4`,
          [row.total, now, row.deal_id, tenantId],
        );
      }
      return true;
    });
  }

  private async attachItems(quotes: QuoteResponse[]): Promise<QuoteResponse[]> {
    if (quotes.length === 0) return quotes;
    const byId = new Map(quotes.map((q) => [q.id, q]));

    const { rows } = await this.db.query<QuoteItemRow>(
      `SELECT id, quote_id, position, category, description, unit, quantity, unit_price, total_price
			FROM crm_quote_items
			WHERE quote_id = ANY($1::uuid[])
			ORDER BY position ASC`,
      [quotes.map((q) => q.id)],
    );
    for (const row of rows) {
      const quote = byId.get(row.quote_id);
      if (!quote) continue;
      const item: QuoteItemResponse = {
        id: row.id,
        position: row.position,
        category: row.category,
        description: row.description,
        unit: row.unit,
        quantity: row.quantity,
        unitPrice: row.unit_price,
        totalPrice: row.total_price,
      };
      quote.items.push(item);
    }
    return quotes;
  }
}
