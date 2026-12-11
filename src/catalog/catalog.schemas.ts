import { z } from 'zod';
import { parseUuid } from '../common/http/helpers.js';

// Mensajes literales de internal/catalog/catalog.go. Los de tipo usan el literal de
// httpx.DecodeJSON; en Go ese error va sin path, aquí va en el campo (ver informe).
const JSON_INVALID = 'JSON inválido';
const ID_MESSAGE = 'El ID del insumo debe ser un UUID válido';
const CATEGORY_MESSAGE =
  'Categoría inválida; use material, labor, subcontract o equipment';
const CATEGORY_QUERY_MESSAGE = 'Categoría inválida';
const SEARCH_MESSAGE = 'La búsqueda no puede superar 100 caracteres';

export const CATALOG_CATEGORIES = [
  'material',
  'labor',
  'subcontract',
  'equipment',
] as const;
export type CatalogCategory = (typeof CATALOG_CATEGORIES)[number];

/** utf8.RuneCountInString de Go: cuenta code points, no unidades UTF-16. */
function runeLength(s: string): number {
  return [...s].length;
}

function inRange(n: number, min: number, max: number): boolean {
  return n >= min && n <= max;
}

/** Ausente o null equivale a cadena vacía: en Go, un string sin valor queda en "". */
const nullToEmpty = (v: unknown) => (v === undefined || v === null ? '' : v);

/** Primer valor de un parámetro de query (q.Get de Go). Vacío = ausente. */
function firstNonEmpty(v: unknown): string | undefined {
  const s = Array.isArray(v) ? v[0] : v;
  return typeof s === 'string' && s !== '' ? s : undefined;
}

// ---- Cuerpo (create y update comparten reglas; create además acepta id) ----

const optionalId = z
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

const itemName = z.preprocess(
  nullToEmpty,
  z
    .string({ error: JSON_INVALID })
    .trim()
    .refine((s) => inRange(runeLength(s), 2, 180), {
      error: 'El nombre debe tener entre 2 y 180 caracteres',
    }),
);

const itemCategory = z.preprocess(
  nullToEmpty,
  z
    .string({ error: JSON_INVALID })
    .trim()
    .pipe(z.enum(CATALOG_CATEGORIES, { error: CATEGORY_MESSAGE })),
);

const itemUnit = z.preprocess(
  nullToEmpty,
  z
    .string({ error: JSON_INVALID })
    .trim()
    .refine((s) => inRange(runeLength(s), 1, 30), {
      error: 'La unidad debe tener entre 1 y 30 caracteres',
    }),
);

/** unitCost ausente o null vale 0 (igual que int64 sin valor en Go). */
const unitCost = z.preprocess(
  (v) => (v === undefined || v === null ? 0 : v),
  z
    .number({ error: JSON_INVALID })
    .int({ error: JSON_INVALID })
    .refine((n) => n >= 0, {
      error: 'El costo unitario no puede ser negativo',
    }),
);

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

const itemFields = {
  name: itemName,
  category: itemCategory,
  unit: itemUnit,
  unitCost,
  code: optionalTrimmed(40),
  suggestedSupplier: optionalTrimmed(150),
  notes: optionalTrimmed(500),
};

/** Cuerpo de POST /catalog. El orden de las claves fija el orden de los issues (igual que Go). */
export const CreateCatalogItemBody = z.object({
  id: optionalId,
  ...itemFields,
});
export type CreateCatalogItemBodyInput = z.output<typeof CreateCatalogItemBody>;

/** Cuerpo de PUT /catalog/:id. El id del cuerpo se ignora (como en Go). */
export const UpdateCatalogItemBody = z.object(itemFields);
export type UpdateCatalogItemBodyInput = z.output<typeof UpdateCatalogItemBody>;

// ---- Query de listado ----

export const ListCatalogQuery = z.object({
  category: z.preprocess(
    firstNonEmpty,
    z
      .string()
      .optional()
      .transform((s) => (s ?? '').trim())
      .refine(
        (s) =>
          s === '' || (CATALOG_CATEGORIES as readonly string[]).includes(s),
        { error: CATEGORY_QUERY_MESSAGE },
      ),
  ),
  search: z
    .preprocess(firstNonEmpty, z.string().optional())
    .transform((s) => (s ?? '').trim())
    .refine((s) => runeLength(s) <= 100, { error: SEARCH_MESSAGE }),
});
export type ListCatalogQueryInput = z.output<typeof ListCatalogQuery>;
