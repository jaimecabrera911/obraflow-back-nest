import { PipeTransform } from '@nestjs/common';
import { z } from 'zod';
import { runeCount } from '../auth/passwords.js';
import { parseUuid, validateEmail } from '../common/http/helpers.js';

// Mensajes y paths idénticos a internal/platform/platform.go. Los issues salen en el mismo orden.

const EMAIL_INVALID = 'Email inválido';
const NAME_MIN = 'El nombre debe tener al menos 2 caracteres';
const NAME_MAX = 'El nombre no puede superar 120 caracteres';
const SEARCH_MAX = 'El término de búsqueda no puede superar 100 caracteres';
const STATUS_INVALID = 'El estado debe ser active o suspended';
const PAGE_INVALID = 'La página debe ser un entero positivo';
const LIMIT_INVALID = 'El límite debe estar entre 1 y 100';

/** Primer valor de un parámetro de query (q.Get de Go). Vacío = ausente. */
function firstNonEmpty(v: unknown): string | undefined {
  const s = Array.isArray(v) ? v[0] : v;
  return typeof s === 'string' && s !== '' ? s : undefined;
}

const GO_INT = /^[+-]?\d+$/;

/** strconv.Atoi de Go: entero con signo opcional; null si no es válido. */
function parseGoInt(raw: string): number | null {
  if (!GO_INT.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) ? n : null;
}

/** Entero opcional de query: ausente = valor por defecto; inválido o fuera de rango = issue. */
function intQuery(
  fallback: number,
  message: string,
  valid: (n: number) => boolean,
) {
  return z
    .preprocess(firstNonEmpty, z.string().optional())
    .transform((raw, ctx) => {
      if (raw === undefined) return fallback;
      const n = parseGoInt(raw);
      if (n === null || !valid(n)) {
        ctx.addIssue({ code: 'custom', message });
        return z.NEVER;
      }
      return n;
    });
}

/** GET /platform/tenants?status=&search=&page=&limit= (objeto no estricto, como q.Get de Go). */
export const ListTenantsQuerySchema = z.object({
  status: z
    .preprocess(firstNonEmpty, z.string().optional())
    .refine(
      (value) =>
        value === undefined || value === 'active' || value === 'suspended',
      STATUS_INVALID,
    ),
  search: z
    .preprocess(firstNonEmpty, z.string().optional())
    .transform((value) => (value ?? '').trim())
    .refine((value) => runeCount(value) <= 100, SEARCH_MAX),
  page: intQuery(1, PAGE_INVALID, (n) => n > 0),
  limit: intQuery(20, LIMIT_INVALID, (n) => n >= 1 && n <= 100),
});
export type ListTenantsQueryInput = z.infer<typeof ListTenantsQuerySchema>;

/** GET /platform/users?search=&page=&limit=. */
export const ListPlatformUsersQuerySchema = z.object({
  search: z
    .preprocess(firstNonEmpty, z.string().optional())
    .transform((value) => (value ?? '').trim())
    .refine((value) => runeCount(value) <= 100, SEARCH_MAX),
  page: intQuery(1, PAGE_INVALID, (n) => n > 0),
  limit: intQuery(20, LIMIT_INVALID, (n) => n >= 1 && n <= 100),
});
export type ListPlatformUsersQueryInput = z.infer<
  typeof ListPlatformUsersQuerySchema
>;

/** POST /platform/tenants. Nombre recortado, 2-120 caracteres; email normalizado. */
export const CreateTenantBody = z.object({
  name: z
    .string({ error: NAME_MIN })
    .trim()
    .superRefine((value, ctx) => {
      const n = runeCount(value);
      if (n < 2) ctx.addIssue({ code: 'custom', message: NAME_MIN });
      else if (n > 120) ctx.addIssue({ code: 'custom', message: NAME_MAX });
    }),
  ownerEmail: z.string({ error: EMAIL_INVALID }).transform((value, ctx) => {
    const email = validateEmail(value);
    if (email === null) {
      ctx.addIssue({ code: 'custom', message: EMAIL_INVALID });
      return z.NEVER;
    }
    return email;
  }),
});
export type CreateTenantBodyInput = z.infer<typeof CreateTenantBody>;

/** Param :id como UUID (400 VALIDATION_ERROR, path "id"), como httpx.ParseUUID de Go. */
export class UuidParamPipe implements PipeTransform<string, string> {
  constructor(private readonly message: string) {}

  transform(value: string): string {
    return parseUuid(value, this.message);
  }
}
