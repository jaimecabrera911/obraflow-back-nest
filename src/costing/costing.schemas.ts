import { z } from 'zod';
import { validationError } from '../common/http/api-error.js';

/*
 * Semántica de json.Unmarshal de Go (httpx.DecodeJSON sin strict):
 * - Campo ausente o null en un string/number no fijo -> valor cero ('' / 0).
 * - Campo puntero (*string, *int) ausente o null -> null.
 * - Claves desconocidas se ignoran.
 * - Cualquier tipo incorrecto -> un único error "JSON inválido" con path "".
 */

const text = z
  .string()
  .nullish()
  .transform((v) => v ?? '');
const amount = z
  .number()
  .nullish()
  .transform((v) => v ?? 0);
const optionalText = z
  .string()
  .nullish()
  .transform((v) => v ?? null);

export const CreateChapterBody = z.object({
  name: text,
  baseCost: amount,
  orderIndex: z
    .number()
    .int()
    .nullish()
    .transform((v) => v ?? null),
});

export const ExpenseBody = z.object({
  chapterId: optionalText,
  budgetItemId: optionalText,
  concept: text,
  category: text,
  registeredBy: text,
  amount,
  quantity: amount,
  unit: text,
  unitPrice: amount,
  taxPercentage: amount,
  receiptUrl: text,
  attachmentUrls: z.array(z.string()).nullish(),
  paymentMethod: z.string().nullish(),
  supplierId: optionalText,
  vendor: text,
  date: text,
  notes: optionalText,
  /** Clave de idempotencia del POST (cola sin conexión). */
  clientRequestId: z.uuid().nullish(),
});

export const ChangeOrderBody = z.object({
  chapterId: optionalText,
  title: text,
  description: text,
  costAmount: amount,
  saleAmount: amount,
  requestedBy: text,
});

/**
 * Decodifica el body como lo hace DecodeJSON de Go. Un body vacío o un tipo incorrecto
 * responde 400 VALIDATION_ERROR con el issue literal de Go (no el de zod).
 */
export function decodeBody<S extends z.ZodType>(
  schema: S,
  raw: unknown,
): z.output<S> {
  if (raw === undefined || raw === null) {
    throw validationError('Datos inválidos', [
      { path: '', message: 'Cuerpo JSON requerido' },
    ]);
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw validationError('Datos inválidos', [
      { path: '', message: 'JSON inválido' },
    ]);
  }
  return parsed.data;
}
