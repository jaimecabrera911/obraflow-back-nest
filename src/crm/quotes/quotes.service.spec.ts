import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '../../config/config.js';
import { ApiError } from '../../common/http/api-error.js';
import type { DatabaseService } from '../../database/database.service.js';
import { QuotesRepository } from './quotes.repository.js';
import {
  buildQuoteHeader,
  priceItems,
  QuotesService,
} from './quotes.service.js';
import type { QuoteItemInput } from './quotes.types.js';

const TENANT = '11111111-1111-4111-8111-111111111111';
const DEAL = '22222222-2222-4222-8222-222222222222';
const QUOTE = '33333333-3333-4333-8333-333333333333';

const quoteRow = (over: Record<string, unknown> = {}) => ({
  id: QUOTE,
  deal_id: DEAL,
  code: 'COT-1',
  status: 'draft',
  currency: 'USD',
  tax_rate: 1900,
  subtotal: 1230000,
  tax_amount: 233700,
  total: 1463700,
  valid_until: null,
  notes: null,
  created_at: '2026-12-10 09:22:31.123456+00',
  updated_at: '2026-12-10 09:22:31+00',
  ...over,
});

const itemRow = (position: number, over: Record<string, unknown> = {}) => ({
  id: `44444444-4444-4444-8444-44444444444${position}`,
  quote_id: QUOTE,
  position,
  category: '01',
  description: 'Cerramiento',
  unit: 'ml',
  quantity: 12000,
  unit_price: 3500,
  total_price: 420000,
  ...over,
});

const ITEMS: QuoteItemInput[] = [
  {
    category: '01',
    description: 'Cerramiento',
    unit: 'ml',
    quantity: 12000,
    unitPrice: 3500,
  },
  {
    category: '02',
    description: 'Excavación',
    unit: 'm3',
    quantity: 45000,
    unitPrice: 1800,
  },
];

/** DatabaseService con query y transaction mockeados. `tx.query` es el cliente de la transacción. */
function makeDb() {
  const tx = { query: vi.fn() };
  const db = {
    query: vi.fn(),
    transaction: vi.fn(async (fn: (t: typeof tx) => Promise<unknown>) =>
      fn(tx),
    ),
  };
  return { db, tx };
}

function makeService(defaultCurrency = 'COP') {
  const { db, tx } = makeDb();
  const config = { defaultCurrency } as AppConfig;
  const service = new QuotesService(
    new QuotesRepository(db as unknown as DatabaseService),
    config,
  );
  return { service, db, tx };
}

async function rejectionOf(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (e) {
    return e as ApiError;
  }
  throw new Error('se esperaba un error');
}

describe('priceItems y buildQuoteHeader (cálculo de totales)', () => {
  it('línea = round(quantity * unitPrice / 100) y cabecera con impuesto (caso de crm_test.go)', () => {
    const items = priceItems(ITEMS);
    expect(items.map((i) => i.totalPrice)).toEqual([420000, 810000]);
    expect(items.map((i) => i.position)).toEqual([1, 2]);

    const header = buildQuoteHeader('COT-1', 'USD', 1900, null, null, items);
    expect(header.subtotal).toBe(1230000);
    expect(header.taxAmount).toBe(233700);
    expect(header.total).toBe(1463700);
  });

  it('redondea la línea y el impuesto al entero más cercano (mitad hacia arriba)', () => {
    // 150 * 1 = 150 -> (150 + 50) / 100 = 2
    expect(
      priceItems([
        {
          category: '01',
          description: 'x',
          unit: 'pza',
          quantity: 150,
          unitPrice: 1,
        },
      ])[0].totalPrice,
    ).toBe(2);
    // subtotal 1 * 1900 = 1900 -> (1900 + 5000) / 10000 = 0 (floor)
    expect(
      buildQuoteHeader(
        'C',
        'USD',
        1900,
        null,
        null,
        priceItems([
          {
            category: '01',
            description: 'x',
            unit: 'pza',
            quantity: 100,
            unitPrice: 1,
          },
        ]),
      ).taxAmount,
    ).toBe(0);
  });
});

describe('QuotesService.createQuote', () => {
  it('usa DEFAULT_CURRENCY cuando no llega moneda y calcula totales', async () => {
    const { service, db, tx } = makeService('COP');
    db.query
      .mockResolvedValueOnce({ rows: [{ exists: true }] }) // dealExists
      .mockResolvedValueOnce({ rows: [quoteRow({ currency: 'COP' })] }) // header
      .mockResolvedValueOnce({ rows: [itemRow(1), itemRow(2)] }); // items
    tx.query
      .mockResolvedValueOnce({ rows: [{ id: QUOTE }] }) // INSERT crm_quotes
      .mockResolvedValue({ rows: [] }); // INSERT items

    const quote = await service.createQuote(TENANT, DEAL, {
      code: 'COT-1',
      taxRate: 1900,
      items: ITEMS,
    });

    const insertParams = tx.query.mock.calls[0][1];
    expect(insertParams).toEqual([
      TENANT,
      DEAL,
      'COT-1',
      'COP',
      1900,
      1230000,
      233700,
      1463700,
      null,
      null,
    ]);
    expect(quote.currency).toBe('COP');
    expect(quote.createdAt).toBe('2026-12-10T09:22:31.123456Z');
    expect(quote.items).toHaveLength(2);
  });

  it('el trato debe existir en el tenant, si no 404 "El trato no existe"', async () => {
    const { service, db, tx } = makeService();
    db.query.mockResolvedValueOnce({ rows: [{ exists: false }] });
    const error = await rejectionOf(
      service.createQuote(TENANT, DEAL, { code: 'COT-1', items: ITEMS }),
    );
    expect(error.getStatus()).toBe(404);
    expect(error.code).toBe('NOT_FOUND');
    expect(error.message).toBe('El trato no existe');
    expect(tx.query).not.toHaveBeenCalled();
  });

  it('código duplicado en el tenant (23505) -> 409 QUOTE_CODE_ALREADY_EXISTS', async () => {
    const { service, db, tx } = makeService();
    db.query.mockResolvedValueOnce({ rows: [{ exists: true }] });
    tx.query.mockRejectedValueOnce(
      Object.assign(new Error('dup'), { code: '23505' }),
    );

    const error = await rejectionOf(
      service.createQuote(TENANT, DEAL, { code: 'COT-2026-001', items: ITEMS }),
    );
    expect(error.getStatus()).toBe(409);
    expect(error.code).toBe('QUOTE_CODE_ALREADY_EXISTS');
    expect(error.message).toBe('Ya existe una cotización con ese código');
  });
});

describe('QuotesService.updateQuote', () => {
  it('cotización enviada no se edita -> 409 QUOTE_NOT_EDITABLE sin tocar la BD', async () => {
    const { service, db, tx } = makeService();
    db.query
      .mockResolvedValueOnce({ rows: [quoteRow({ status: 'sent' })] })
      .mockResolvedValueOnce({ rows: [itemRow(1)] });

    const error = await rejectionOf(service.updateQuote(TENANT, QUOTE, {}));
    expect(error.getStatus()).toBe(409);
    expect(error.code).toBe('QUOTE_NOT_EDITABLE');
    expect(error.message).toBe(
      'La cotización no es editable en su estado actual',
    );
    expect(db.transaction).not.toHaveBeenCalled();
    expect(tx.query).not.toHaveBeenCalled();
  });

  it('sin partidas nuevas reprecia las actuales y mantiene los campos no enviados', async () => {
    const { service, db, tx } = makeService();
    db.query
      .mockResolvedValueOnce({ rows: [quoteRow({ notes: 'antes' })] })
      .mockResolvedValueOnce({ rows: [itemRow(1)] })
      .mockResolvedValueOnce({
        rows: [quoteRow({ code: 'COT-9', notes: 'antes' })],
      })
      .mockResolvedValueOnce({ rows: [itemRow(1)] });
    tx.query.mockResolvedValue({ rows: [{ id: QUOTE }] });

    await service.updateQuote(TENANT, QUOTE, { code: 'COT-9' });

    const updateParams = tx.query.mock.calls[0][1];
    expect(updateParams.slice(0, 3)).toEqual(['COT-9', 'USD', 1900]);
    expect(updateParams[7]).toBe('antes'); // notes sin tocar
  });

  it('UPDATE que no encuentra fila (ya no es draft) -> 409 QUOTE_NOT_EDITABLE', async () => {
    const { service, db, tx } = makeService();
    db.query
      .mockResolvedValueOnce({ rows: [quoteRow()] })
      .mockResolvedValueOnce({ rows: [itemRow(1)] });
    tx.query.mockResolvedValueOnce({ rows: [] });

    const error = await rejectionOf(
      service.updateQuote(TENANT, QUOTE, { items: ITEMS }),
    );
    expect(error.code).toBe('QUOTE_NOT_EDITABLE');
    expect(error.getStatus()).toBe(409);
  });
});

describe('QuotesService.changeStatus', () => {
  it('draft -> approved no está permitido -> 409 QUOTE_INVALID_STATUS_TRANSITION', async () => {
    const { service, db, tx } = makeService();
    db.query
      .mockResolvedValueOnce({ rows: [quoteRow({ status: 'draft' })] })
      .mockResolvedValueOnce({ rows: [] });

    const error = await rejectionOf(
      service.changeStatus(TENANT, QUOTE, 'approved'),
    );
    expect(error.getStatus()).toBe(409);
    expect(error.code).toBe('QUOTE_INVALID_STATUS_TRANSITION');
    expect(error.message).toBe(
      'No se puede pasar una cotización de draft a approved',
    );
    expect(tx.query).not.toHaveBeenCalled();
  });

  it('aprobar una cotización enviada copia su total al trato (estimated_value)', async () => {
    const { service, db, tx } = makeService();
    db.query
      .mockResolvedValueOnce({ rows: [quoteRow({ status: 'sent' })] })
      .mockResolvedValueOnce({ rows: [itemRow(1)] })
      .mockResolvedValueOnce({ rows: [quoteRow({ status: 'approved' })] })
      .mockResolvedValueOnce({ rows: [itemRow(1)] });
    tx.query
      .mockResolvedValueOnce({ rows: [{ deal_id: DEAL, total: 5000000 }] }) // UPDATE crm_quotes
      .mockResolvedValueOnce({ rows: [] }); // UPDATE crm_deals

    const quote = await service.changeStatus(TENANT, QUOTE, 'approved');

    expect(quote.status).toBe('approved');
    const dealSql = tx.query.mock.calls[1][0] as string;
    expect(dealSql).toContain('UPDATE crm_deals SET estimated_value');
    expect(tx.query.mock.calls[1][1]).toEqual([
      5000000,
      expect.any(Date),
      DEAL,
      TENANT,
    ]);
  });

  it('rechazar no sincroniza el trato', async () => {
    const { service, db, tx } = makeService();
    db.query
      .mockResolvedValueOnce({ rows: [quoteRow({ status: 'sent' })] })
      .mockResolvedValueOnce({ rows: [itemRow(1)] })
      .mockResolvedValueOnce({ rows: [quoteRow({ status: 'rejected' })] })
      .mockResolvedValueOnce({ rows: [itemRow(1)] });
    tx.query.mockResolvedValueOnce({ rows: [{ deal_id: DEAL, total: 100 }] });

    await service.changeStatus(TENANT, QUOTE, 'rejected');
    expect(tx.query).toHaveBeenCalledTimes(1);
  });

  it('cotización de otro tenant no existe -> 404 "La cotización no existe"', async () => {
    const { service, db } = makeService();
    db.query.mockResolvedValueOnce({ rows: [] });
    const error = await rejectionOf(
      service.changeStatus(TENANT, QUOTE, 'sent'),
    );
    expect(error.getStatus()).toBe(404);
    expect(error.message).toBe('La cotización no existe');
  });
});

describe('QuotesService.listQuotes', () => {
  beforeEach(() => vi.clearAllMocks());

  it('devuelve lista vacía (no null) cuando el trato no tiene cotizaciones', async () => {
    const { service, db } = makeService();
    db.query
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [] });
    await expect(service.listQuotes(TENANT, DEAL)).resolves.toEqual([]);
  });
});
