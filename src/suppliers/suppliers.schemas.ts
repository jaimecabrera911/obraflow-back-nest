import { z } from 'zod';
import { ContactListSchema } from '../crm/clients/clients.schemas.js';
import { parseUuid } from '../common/http/helpers.js';

const JSON_INVALID = 'JSON inválido';
const ID_MESSAGE = 'El ID debe ser un UUID válido';

export const SUPPLIER_CATEGORIES = [
  'material',
  'finish',
  'subcontract',
  'equipment',
  'transport',
  'general',
] as const;
export type SupplierCategory = (typeof SUPPLIER_CATEGORIES)[number];

const runeLength = (s: string): number => [...s].length;
const nullToEmpty = (v: unknown) => (v === undefined || v === null ? '' : v);

function firstNonEmpty(v: unknown): string | undefined {
  const s = Array.isArray(v) ? v[0] : v;
  return typeof s === 'string' && s !== '' ? s : undefined;
}

/** Texto opcional: trim y longitud máxima. Vacío = NULL. */
const optionalTrimmed = (max: number) =>
  z
    .string({ error: JSON_INVALID })
    .trim()
    .refine((s) => runeLength(s) <= max, {
      error: `No puede superar ${max} caracteres`,
    })
    .transform((s) => (s === '' ? null : s))
    .nullish();

const optionalUuid = z
  .string({ error: JSON_INVALID })
  .nullish()
  .transform((raw, ctx) => {
    if (raw === null || raw === undefined || raw.trim() === '')
      return undefined;
    try {
      return parseUuid(raw, ID_MESSAGE);
    } catch {
      ctx.addIssue({ code: 'custom', message: ID_MESSAGE });
      return z.NEVER;
    }
  });

const supplierName = z.preprocess(
  nullToEmpty,
  z
    .string({ error: JSON_INVALID })
    .trim()
    .refine((s) => runeLength(s) >= 2 && runeLength(s) <= 150, {
      error: 'El nombre debe tener entre 2 y 150 caracteres',
    }),
);

/** Código histórico de categoría (material, finish...). Se resuelve contra las categorías del tenant. */
const supplierCategoryCode = z.preprocess(
  (v) => (v === undefined || v === null ? '' : v),
  z
    .string({ error: JSON_INVALID })
    .trim()
    .refine((s) => runeLength(s) <= 60, {
      error: 'Categoría inválida',
    })
    .transform((s) => (s === '' ? undefined : s)),
);

/** Cuerpo de POST /suppliers y PUT /suppliers/:id (el id del cuerpo se ignora). */
export const SaveSupplierBody = z.object({
  name: supplierName,
  /** Omitido = se conserva el actual; vacío o null = se borra. */
  tradeName: optionalTrimmed(150),
  category: supplierCategoryCode,
  categoryId: optionalUuid,
  departmentId: optionalUuid,
  cityId: optionalUuid,
  address: optionalTrimmed(200),
  documentType: optionalTrimmed(30),
  taxId: optionalTrimmed(40),
  phone: optionalTrimmed(40),
  email: optionalTrimmed(150),
  bankInfo: optionalTrimmed(300),
  notes: optionalTrimmed(500),
  isActive: z.boolean({ error: JSON_INVALID }).nullish(),
  /** Reemplaza la lista completa; omitido o null = no tocar. */
  contacts: ContactListSchema,
  /** Omitido = se conserva; vacío o null = sin preferido. */
  preferredPaymentMethodId: z
    .union([z.uuid(ID_MESSAGE), z.literal('').transform(() => null)])
    .nullish(),
});
export type SaveSupplierBodyInput = z.output<typeof SaveSupplierBody>;

export const SaveOfferingBody = z.object({
  catalogItemId: optionalUuid,
  designCatalogItemId: optionalUuid,
  unitPrice: z.preprocess(
    (v) => (v === undefined || v === null ? 0 : v),
    z
      .number({ error: JSON_INVALID })
      .int({ error: JSON_INVALID })
      .refine((n) => n >= 0, {
        error: 'El precio unitario no puede ser negativo',
      }),
  ),
  supplierSku: optionalTrimmed(60),
  leadTimeDays: z
    .number({ error: JSON_INVALID })
    .int({ error: JSON_INVALID })
    .refine((n) => n >= 0 && n <= 365, {
      error: 'El tiempo de entrega debe estar entre 0 y 365 días',
    })
    .nullish(),
  isPreferred: z.boolean({ error: JSON_INVALID }).nullish(),
  minOrderQty: z
    .number({ error: JSON_INVALID })
    .int({ error: JSON_INVALID })
    .refine((n) => n >= 1 && n <= 1_000_000, {
      error: 'El pedido mínimo debe estar entre 1 y 1.000.000',
    })
    .nullish(),
  availability: z
    .enum(['in_stock', 'on_request', 'out_of_stock'], {
      error: 'Disponibilidad inválida; use in_stock, on_request u out_of_stock',
    })
    .nullish(),
  stockQuantity: z
    .number({ error: JSON_INVALID })
    .int({ error: JSON_INVALID })
    .refine((n) => n >= 0 && n <= 100_000_000, {
      error: 'El stock debe ser un entero mayor o igual a 0',
    })
    .nullish(),
  notes: optionalTrimmed(500),
});
export type SaveOfferingBodyInput = z.output<typeof SaveOfferingBody>;

export const ListSuppliersQuery = z.object({
  /** Código de categoría; vacío = todas. */
  category: z.preprocess(
    firstNonEmpty,
    z
      .string()
      .optional()
      .transform((s) => (s ?? '').trim()),
  ),
  search: z
    .preprocess(firstNonEmpty, z.string().optional())
    .transform((s) => (s ?? '').trim())
    .refine((s) => runeLength(s) <= 100, {
      error: 'La búsqueda no puede superar 100 caracteres',
    }),
  includeInactive: z
    .preprocess(firstNonEmpty, z.string().optional())
    .transform((s) => s === 'true'),
});
export type ListSuppliersQueryInput = z.output<typeof ListSuppliersQuery>;

export const SummaryQuery = z.object({
  projectId: z.preprocess(firstNonEmpty, optionalUuid),
});
export type SummaryQueryInput = z.output<typeof SummaryQuery>;
