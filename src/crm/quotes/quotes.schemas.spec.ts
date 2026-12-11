import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { ApiError } from '../../common/http/api-error.js';
import { ZodValidationPipe } from '../../common/validation/zod-validation.pipe.js';
import {
  changeQuoteStatusSchema,
  createQuoteSchema,
  QUOTE_MESSAGES,
  toCreateQuoteInput,
  toUpdateQuoteInput,
  updateQuoteSchema,
} from './quotes.schemas.js';

/** Issues de validación (path y message) que devuelve el pipe para un valor inválido. */
function issuesOf(
  schema: z.ZodType,
  value: unknown,
): { path: string; message: string }[] {
  try {
    new ZodValidationPipe(schema).transform(value);
  } catch (e) {
    const error = e as ApiError;
    expect(error).toBeInstanceOf(ApiError);
    expect(error.getStatus()).toBe(400);
    return (error.details as { path: string; message: string }[]) ?? [];
  }
  throw new Error('se esperaba un error de validación');
}

const validItem = {
  category: '01 Obras preliminares',
  description: 'Cerramiento perimetral',
  unit: 'ml',
  quantity: 12000,
  unitPrice: 3500,
};

describe('createQuoteSchema', () => {
  it('acepta una cotización válida y normaliza código, moneda y textos', () => {
    const body = new ZodValidationPipe(createQuoteSchema).transform({
      code: '  COT-2026-001 ',
      currency: 'usd',
      taxRate: 1900,
      notes: '  Validez 30 días  ',
      items: [{ ...validItem, category: ' 01 ' }],
    });
    expect(toCreateQuoteInput(body!)).toEqual({
      code: 'COT-2026-001',
      currency: 'USD',
      taxRate: 1900,
      validUntil: null,
      notes: 'Validez 30 días',
      items: [{ ...validItem, category: '01' }],
    });
  });

  it('sin moneda, impuesto ni validez devuelve los valores por defecto del servicio', () => {
    const body = new ZodValidationPipe(createQuoteSchema).transform({
      code: 'COT-1',
      items: [validItem],
    });
    const input = toCreateQuoteInput(body!);
    expect(input.currency).toBeNull();
    expect(input.taxRate).toBeNull();
    expect(input.validUntil).toBeNull();
    expect(input.notes).toBeNull();
  });

  it('convierte validUntil a UTC RFC3339Nano', () => {
    const body = new ZodValidationPipe(createQuoteSchema).transform({
      code: 'COT-1',
      validUntil: '2026-12-15T02:00:00.000+02:00',
      items: [validItem],
    });
    expect(toCreateQuoteInput(body!).validUntil).toBe(
      '2026-12-15T00:00:00.000Z',
    );
  });

  it('cuerpo sin código ni partidas: código vacío y falta de partidas, en ese orden', () => {
    expect(issuesOf(createQuoteSchema, {})).toEqual([
      { path: 'code', message: QUOTE_MESSAGES.code },
      { path: 'items', message: QUOTE_MESSAGES.itemsMin },
    ]);
  });

  it('código de más de 30 caracteres y moneda inválida', () => {
    expect(
      issuesOf(createQuoteSchema, {
        code: 'x'.repeat(31),
        currency: 'COPES',
        items: [validItem],
      }),
    ).toEqual([
      { path: 'code', message: 'El código debe tener entre 1 y 30 caracteres' },
      {
        path: 'currency',
        message: 'La moneda debe ser un código ISO de 3 letras',
      },
    ]);
  });

  it('impuesto fuera de 0..10000 y notas de más de 2000 caracteres', () => {
    expect(
      issuesOf(createQuoteSchema, {
        code: 'COT-1',
        taxRate: 10001,
        notes: 'n'.repeat(2001),
        items: [validItem],
      }),
    ).toEqual([
      { path: 'taxRate', message: 'El impuesto debe estar entre 0 y 10000' },
      { path: 'notes', message: 'Las notas no pueden superar 2000 caracteres' },
    ]);
  });

  it('validez que no es RFC3339 con zona', () => {
    expect(
      issuesOf(createQuoteSchema, {
        code: 'COT-1',
        validUntil: '2026-12-15',
        items: [validItem],
      }),
    ).toEqual([
      { path: 'validUntil', message: 'La validez debe ser ISO 8601 UTC' },
    ]);
  });

  it('más de 500 partidas: solo el conteo, y luego las incidencias de cada partida con path "items"', () => {
    const items = Array.from({ length: 501 }, () => validItem);
    expect(issuesOf(createQuoteSchema, { code: 'COT-1', items })).toEqual([
      { path: 'items', message: 'La cotización no puede superar 500 partidas' },
    ]);
  });

  it('partida inválida: todas sus incidencias salen con path "items" y en orden', () => {
    expect(
      issuesOf(createQuoteSchema, {
        code: 'COT-1',
        items: [
          {
            category: '',
            description: 'a',
            unit: 'xx',
            quantity: 0,
            unitPrice: -1,
          },
        ],
      }),
    ).toEqual([
      {
        path: 'items',
        message: 'La categoría debe tener entre 1 y 120 caracteres',
      },
      {
        path: 'items',
        message: 'La descripción debe tener entre 2 y 255 caracteres',
      },
      { path: 'items', message: 'La unidad de medida no es válida' },
      { path: 'items', message: 'La cantidad debe ser mayor a 0' },
      { path: 'items', message: 'El precio unitario no puede ser negativo' },
    ]);
  });

  it('partida null cuenta como partida vacía (Go deserializa a valores cero)', () => {
    expect(
      issuesOf(createQuoteSchema, { code: 'COT-1', items: [null] }),
    ).toHaveLength(5);
  });
});

describe('updateQuoteSchema (PATCH)', () => {
  it('cuerpo vacío -> "Debe enviar al menos un campo para actualizar" con path ""', () => {
    expect(issuesOf(updateQuoteSchema, {})).toEqual([
      { path: '', message: QUOTE_MESSAGES.emptyUpdate },
    ]);
  });

  it('campos null de tipo puntero no cuentan como enviados', () => {
    expect(issuesOf(updateQuoteSchema, { code: null, taxRate: null })).toEqual([
      { path: '', message: QUOTE_MESSAGES.emptyUpdate },
    ]);
  });

  it('notes y validUntil: ausente = no tocar, null = NULL, valor = valor', () => {
    const untouched = toUpdateQuoteInput(
      new ZodValidationPipe(updateQuoteSchema).transform({ code: 'COT-9' })!,
    );
    expect(untouched.notes).toBeUndefined();
    expect(untouched.validUntil).toBeUndefined();
    expect(untouched.items).toBeUndefined();

    const cleared = toUpdateQuoteInput(
      new ZodValidationPipe(updateQuoteSchema).transform({
        notes: null,
        validUntil: null,
      })!,
    );
    expect(cleared.notes).toBeNull();
    expect(cleared.validUntil).toBeNull();

    const set = toUpdateQuoteInput(
      new ZodValidationPipe(updateQuoteSchema).transform({
        notes: '  nota  ',
        validUntil: '2026-12-15T00:00:00Z',
      })!,
    );
    expect(set.notes).toBe('nota');
    expect(set.validUntil).toBe('2026-12-15T00:00:00Z');
  });

  it('items: [] es un intento de cambio y falla el conteo; items ausente no', () => {
    expect(issuesOf(updateQuoteSchema, { items: [] })).toEqual([
      { path: 'items', message: QUOTE_MESSAGES.itemsMin },
    ]);
  });

  it('código vacío tras recortar espacios', () => {
    expect(issuesOf(updateQuoteSchema, { code: '   ' })).toEqual([
      { path: 'code', message: 'El código debe tener entre 1 y 30 caracteres' },
    ]);
  });
});

describe('changeQuoteStatusSchema', () => {
  it('acepta sent, approved y rejected', () => {
    for (const status of ['sent', 'approved', 'rejected']) {
      expect(() =>
        new ZodValidationPipe(changeQuoteStatusSchema).transform({ status }),
      ).not.toThrow();
    }
  });

  it('otro estado o ausente -> mensaje de estado en español', () => {
    const expected = [
      {
        path: 'status',
        message: "El estado debe ser 'sent', 'approved' o 'rejected'",
      },
    ];
    expect(issuesOf(changeQuoteStatusSchema, { status: 'draft' })).toEqual(
      expected,
    );
    expect(issuesOf(changeQuoteStatusSchema, {})).toEqual(expected);
  });
});
