import { z } from 'zod';
import { validateEmail } from '../common/http/helpers.js';

// Mensajes literales de internal/branches/branches.go. Los de tipo (JSON mal formado) usan el
// literal de httpx.DecodeJSON; en Go ese error va sin path, aquí va en el campo (ver informe).
const JSON_INVALID = 'JSON inválido';
const NAME_MSG = 'El nombre debe tener entre 2 y 120 caracteres';
const CODE_MSG =
  'El código debe tener entre 2 y 20 caracteres alfanuméricos o guiones';
const STATUS_MSG = "El estado debe ser 'active' o 'inactive'";
const EMPTY_UPDATE_MSG = 'Debe enviar al menos un campo para actualizar';
const EMAIL_LENGTH_MSG =
  'El correo electrónico no puede superar 255 caracteres';
const EMAIL_INVALID_MSG = 'El correo electrónico no es válido';
const CODE_PATTERN = /^[A-Za-z0-9-]+$/;

export const BRANCH_STATUSES = ['active', 'inactive'] as const;

/** utf8.RuneCountInString de Go: cuenta code points, no unidades UTF-16 como `.length`. */
export function runeLength(s: string): number {
  return [...s].length;
}

function inRange(n: number, min: number, max: number): boolean {
  return n >= min && n <= max;
}

function isValidCode(s: string): boolean {
  return inRange(runeLength(s), 2, 20) && CODE_PATTERN.test(s);
}

/** Ausente o null equivale a cadena vacía: en Go, un string sin valor queda en "". */
const nullToEmpty = (v: unknown) => (v === undefined || v === null ? '' : v);

/** Primer valor de un parámetro de query (q.Get de Go). Vacío = ausente. */
export function firstNonEmpty(v: unknown): string | undefined {
  const s = Array.isArray(v) ? v[0] : v;
  return typeof s === 'string' && s !== '' ? s : undefined;
}

const GO_INT = /^[+-]?\d+$/;
const INT64_MIN = -(2n ** 63n);
const INT64_MAX = 2n ** 63n - 1n;

/** strconv.Atoi de Go: entero con signo opcional dentro de int64; null si no es válido. */
export function parseGoInt(raw: string): number | null {
  if (!GO_INT.test(raw)) return null;
  const big = BigInt(raw);
  if (big < INT64_MIN || big > INT64_MAX) return null;
  return Number(big);
}

function intQuery(
  fallback: number,
  msg: string,
  valid: (n: number) => boolean,
) {
  return z
    .preprocess(firstNonEmpty, z.string().optional())
    .transform((raw, ctx) => {
      if (raw === undefined) return fallback;
      const n = parseGoInt(raw);
      if (n === null || !valid(n)) {
        ctx.addIssue({ code: 'custom', message: msg });
        return z.NEVER;
      }
      return n;
    });
}

// ---- Cuerpo ----

const requiredName = z.preprocess(
  nullToEmpty,
  z
    .string({ error: JSON_INVALID })
    .trim()
    .refine((s) => inRange(runeLength(s), 2, 120), { error: NAME_MSG }),
);

const createCode = z.preprocess(
  nullToEmpty,
  z
    .string({ error: JSON_INVALID })
    .trim()
    .transform((s) => s.toUpperCase())
    .refine(isValidCode, { error: CODE_MSG }),
);

/** Optional[string] de PATCH para name/code/status: null se trata como ausente (como en Go). */
const patchName = z
  .string({ error: JSON_INVALID })
  .trim()
  .refine((s) => inRange(runeLength(s), 2, 120), { error: NAME_MSG })
  .nullish()
  .transform((v) => v ?? undefined);

const patchCode = z
  .string({ error: JSON_INVALID })
  .trim()
  .transform((s) => s.toUpperCase())
  .refine(isValidCode, { error: CODE_MSG })
  .nullish()
  .transform((v) => v ?? undefined);

const patchStatus = z
  .enum(BRANCH_STATUSES, { error: STATUS_MSG })
  .nullish()
  .transform((v) => v ?? undefined);

/** Texto opcional: trim y longitud. Vacío se guarda como "" (igual que Go). */
const optionalText = (max: number, msg: string) =>
  z
    .string({ error: JSON_INVALID })
    .trim()
    .refine((s) => runeLength(s) <= max, { error: msg })
    .nullish();

/** Email opcional: vacío = NULL; si no, máx. 255 runas y formato válido; se normaliza a minúsculas. */
const optionalEmail = z
  .string({ error: JSON_INVALID })
  .trim()
  .transform((s, ctx) => {
    if (s === '') return null;
    if (runeLength(s) > 255) {
      ctx.addIssue({ code: 'custom', message: EMAIL_LENGTH_MSG });
      return z.NEVER;
    }
    const normalized = validateEmail(s);
    if (normalized === null) {
      ctx.addIssue({ code: 'custom', message: EMAIL_INVALID_MSG });
      return z.NEVER;
    }
    return normalized;
  })
  .nullish();

export const CreateBranchBody = z.object({
  name: requiredName,
  code: createCode,
  address: optionalText(255, 'La dirección no puede superar 255 caracteres'),
  city: optionalText(100, 'La ciudad no puede superar 100 caracteres'),
  phone: optionalText(30, 'El teléfono no puede superar 30 caracteres'),
  email: optionalEmail,
});
export type CreateBranchBodyInput = z.output<typeof CreateBranchBody>;

export const UpdateBranchBody = z
  .object({
    name: patchName,
    code: patchCode,
    status: patchStatus,
    address: optionalText(255, 'La dirección no puede superar 255 caracteres'),
    city: optionalText(100, 'La ciudad no puede superar 100 caracteres'),
    phone: optionalText(30, 'El teléfono no puede superar 30 caracteres'),
    email: optionalEmail,
  })
  .refine(
    (b) =>
      b.name !== undefined ||
      b.code !== undefined ||
      b.status !== undefined ||
      b.address !== undefined ||
      b.city !== undefined ||
      b.phone !== undefined ||
      b.email !== undefined,
    { error: EMPTY_UPDATE_MSG },
  );
export type UpdateBranchBodyInput = z.output<typeof UpdateBranchBody>;

// ---- Query de listado ----

export const ListBranchesQuery = z.object({
  status: z.preprocess(
    firstNonEmpty,
    z.enum(BRANCH_STATUSES, { error: STATUS_MSG }).optional(),
  ),
  search: z
    .preprocess(firstNonEmpty, z.string().optional())
    .transform((s) => (s ?? '').trim())
    .refine((s) => runeLength(s) <= 100, {
      error: 'El término de búsqueda no puede superar 100 caracteres',
    }),
  page: intQuery(1, 'La página debe ser un entero positivo', (n) => n > 0),
  limit: intQuery(20, 'El límite debe estar entre 1 y 100', (n) =>
    inRange(n, 1, 100),
  ),
});
export type ListBranchesQueryInput = z.output<typeof ListBranchesQuery>;
