import { z } from 'zod';
import { parseIsoUtc, runeLength } from '../shared/validation.js';
import {
  QUOTE_UNITS,
  type CreateQuoteInput,
  type QuoteItemInput,
  type UpdateQuoteInput,
} from './quotes.types.js';

/** Mensajes literales del Go (internal/crm/quotes.go y deals.go). */
export const QUOTE_MESSAGES = {
  dealId: 'El ID del trato debe ser un UUID válido',
  id: 'El ID de la cotización debe ser un UUID válido',
  code: 'El código debe tener entre 1 y 30 caracteres',
  currency: 'La moneda debe ser un código ISO de 3 letras',
  taxRate: 'El impuesto debe estar entre 0 y 10000',
  validUntil: 'La validez debe ser ISO 8601 UTC',
  notes: 'Las notas no pueden superar 2000 caracteres',
  itemsMin: 'La cotización debe tener al menos una partida',
  itemsMax: 'La cotización no puede superar 500 partidas',
  category: 'La categoría debe tener entre 1 y 120 caracteres',
  description: 'La descripción debe tener entre 2 y 255 caracteres',
  unit: 'La unidad de medida no es válida',
  quantity: 'La cantidad debe ser mayor a 0',
  unitPrice: 'El precio unitario no puede ser negativo',
  status: "El estado debe ser 'sent', 'approved' o 'rejected'",
  emptyUpdate: 'Debe enviar al menos un campo para actualizar',
  /** Tipo JSON incorrecto. Go responde JSON inválido sin path; aquí queda con el path del campo. */
  json: 'JSON inválido',
} as const;

const CURRENCY_RE = /^[A-Za-z]{3}$/;
/** Estados destino aceptados por POST /crm/quotes/:id/status (Go: status != sent/approved/rejected). */
const TARGET_STATUSES = ['sent', 'approved', 'rejected'] as const;

type Ctx = z.RefinementCtx;

function fail(ctx: Ctx, message: string, path?: PropertyKey[]): void {
  ctx.addIssue(
    path ? { code: 'custom', message, path } : { code: 'custom', message },
  );
}

function checkCode(value: string, ctx: Ctx): void {
  const n = runeLength(value.trim());
  if (n < 1 || n > 30) fail(ctx, QUOTE_MESSAGES.code);
}

function checkCurrency(value: string, ctx: Ctx): void {
  if (!CURRENCY_RE.test(value.trim().toUpperCase()))
    fail(ctx, QUOTE_MESSAGES.currency);
}

function checkTaxRate(value: number, ctx: Ctx): void {
  if (!Number.isInteger(value) || value < 0 || value > 10000) {
    fail(ctx, QUOTE_MESSAGES.taxRate);
  }
}

function checkValidUntil(value: string, ctx: Ctx): void {
  if (parseIsoUtc(value) === null) fail(ctx, QUOTE_MESSAGES.validUntil);
}

function checkNotes(value: string, ctx: Ctx): void {
  if (runeLength(value.trim()) > 2000) fail(ctx, QUOTE_MESSAGES.notes);
}

const rawQuoteItemSchema = z
  .object({
    category: z.string({ error: QUOTE_MESSAGES.json }).nullish(),
    description: z.string({ error: QUOTE_MESSAGES.json }).nullish(),
    unit: z.string({ error: QUOTE_MESSAGES.json }).nullish(),
    quantity: z.number({ error: QUOTE_MESSAGES.json }).nullish(),
    unitPrice: z.number({ error: QUOTE_MESSAGES.json }).nullish(),
  })
  .nullish();

export type RawQuoteItem = z.infer<typeof rawQuoteItemSchema>;

/** Reglas por partida. Todas las incidencias llevan path "items", como en Go. */
function checkItems(items: readonly RawQuoteItem[], ctx: Ctx): void {
  for (const item of items) {
    const category = runeLength((item?.category ?? '').trim());
    if (category < 1 || category > 120) fail(ctx, QUOTE_MESSAGES.category);

    const description = runeLength((item?.description ?? '').trim());
    if (description < 2 || description > 255)
      fail(ctx, QUOTE_MESSAGES.description);

    if (!QUOTE_UNITS.has(item?.unit ?? '')) fail(ctx, QUOTE_MESSAGES.unit);

    const quantity = item?.quantity;
    if (quantity == null || !Number.isInteger(quantity) || quantity <= 0) {
      fail(ctx, QUOTE_MESSAGES.quantity);
    }

    const unitPrice = item?.unitPrice;
    if (unitPrice == null || !Number.isInteger(unitPrice) || unitPrice < 0) {
      fail(ctx, QUOTE_MESSAGES.unitPrice);
    }
  }
}

function checkItemCount(count: number, ctx: Ctx): void {
  if (count < 1) fail(ctx, QUOTE_MESSAGES.itemsMin);
  else if (count > 500) fail(ctx, QUOTE_MESSAGES.itemsMax);
}

/** POST: el campo ausente cuenta como lista vacía (Go deserializa a nil y falla el conteo). */
const createItemsField = z
  .array(rawQuoteItemSchema, { error: QUOTE_MESSAGES.json })
  .nullish()
  .transform((items) => items ?? [])
  .superRefine((items, ctx) => {
    checkItemCount(items.length, ctx);
    checkItems(items, ctx);
  });

/** PATCH: ausente o null = no tocar las partidas. */
const updateItemsField = z
  .array(rawQuoteItemSchema, { error: QUOTE_MESSAGES.json })
  .superRefine((items, ctx) => {
    checkItemCount(items.length, ctx);
    checkItems(items, ctx);
  })
  .nullish();

export const createQuoteSchema = z.object({
  code: z
    .string({ error: QUOTE_MESSAGES.json })
    .nullish()
    .transform((v) => (v ?? '').trim())
    .superRefine((v, ctx) => checkCode(v, ctx)),
  currency: z
    .string({ error: QUOTE_MESSAGES.json })
    .superRefine((v, ctx) => checkCurrency(v, ctx))
    .nullish(),
  taxRate: z
    .number({ error: QUOTE_MESSAGES.json })
    .superRefine((v, ctx) => checkTaxRate(v, ctx))
    .nullish(),
  validUntil: z
    .string({ error: QUOTE_MESSAGES.json })
    .superRefine((v, ctx) => checkValidUntil(v, ctx))
    .nullish(),
  notes: z
    .string({ error: QUOTE_MESSAGES.json })
    .superRefine((v, ctx) => checkNotes(v, ctx))
    .nullish(),
  items: createItemsField,
});

export const updateQuoteSchema = z
  .object({
    code: z
      .string({ error: QUOTE_MESSAGES.json })
      .superRefine((v, ctx) => checkCode(v, ctx))
      .nullish(),
    currency: z
      .string({ error: QUOTE_MESSAGES.json })
      .superRefine((v, ctx) => checkCurrency(v, ctx))
      .nullish(),
    taxRate: z
      .number({ error: QUOTE_MESSAGES.json })
      .superRefine((v, ctx) => checkTaxRate(v, ctx))
      .nullish(),
    validUntil: z
      .string({ error: QUOTE_MESSAGES.json })
      .superRefine((v, ctx) => checkValidUntil(v, ctx))
      .nullable()
      .optional(),
    notes: z
      .string({ error: QUOTE_MESSAGES.json })
      .superRefine((v, ctx) => checkNotes(v, ctx))
      .nullable()
      .optional(),
    items: updateItemsField,
  })
  .superRefine((body, ctx) => {
    const touched =
      body.code != null ||
      body.currency != null ||
      body.taxRate != null ||
      body.validUntil !== undefined ||
      body.notes !== undefined ||
      body.items != null;
    if (!touched) fail(ctx, QUOTE_MESSAGES.emptyUpdate, []);
  });

export const changeQuoteStatusSchema = z.object({
  status: z.enum(TARGET_STATUSES, { error: QUOTE_MESSAGES.status }),
});

export type CreateQuoteBody = z.infer<typeof createQuoteSchema>;
export type UpdateQuoteBody = z.infer<typeof updateQuoteSchema>;
export type ChangeQuoteStatusBody = z.infer<typeof changeQuoteStatusSchema>;

function toItemInputs(items: readonly RawQuoteItem[]): QuoteItemInput[] {
  return items.map((item) => ({
    category: (item?.category ?? '').trim(),
    description: (item?.description ?? '').trim(),
    unit: item?.unit ?? '',
    quantity: item?.quantity ?? 0,
    unitPrice: item?.unitPrice ?? 0,
  }));
}

/** Convierte un body ya validado en la entrada del servicio (moneda en mayúsculas, texto sin espacios). */
export function toCreateQuoteInput(body: CreateQuoteBody): CreateQuoteInput {
  return {
    code: body.code,
    currency: body.currency == null ? null : body.currency.trim().toUpperCase(),
    taxRate: body.taxRate ?? null,
    validUntil: body.validUntil == null ? null : parseIsoUtc(body.validUntil),
    notes: body.notes == null ? null : body.notes.trim(),
    items: toItemInputs(body.items),
  };
}

/** PATCH: undefined = no tocar, null = NULL, valor = valor. */
export function toUpdateQuoteInput(body: UpdateQuoteBody): UpdateQuoteInput {
  return {
    code: body.code == null ? undefined : body.code.trim(),
    currency:
      body.currency == null ? undefined : body.currency.trim().toUpperCase(),
    taxRate: body.taxRate ?? undefined,
    validUntil:
      body.validUntil === undefined
        ? undefined
        : body.validUntil === null
          ? null
          : parseIsoUtc(body.validUntil),
    notes:
      body.notes === undefined
        ? undefined
        : body.notes === null
          ? null
          : body.notes.trim(),
    items: body.items == null ? undefined : toItemInputs(body.items),
  };
}
