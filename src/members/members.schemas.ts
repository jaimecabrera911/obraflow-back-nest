import { z } from 'zod';
import { parseUuid } from '../common/http/helpers.js';

/** Mensajes literales de members.go. */
export const JSON_INVALID_MESSAGE = 'JSON inválido';
export const PAGE_NOT_INT_MESSAGE = 'La página debe ser un número entero';
export const PAGE_NOT_POSITIVE_MESSAGE = 'La página debe ser mayor a 0';
export const LIMIT_NOT_INT_MESSAGE = 'El límite debe ser un número entero';
export const LIMIT_NOT_POSITIVE_MESSAGE = 'El límite debe ser mayor a 0';
export const LIMIT_MAX_MESSAGE = 'El límite no puede superar 100';
export const SEARCH_MAX_MESSAGE =
  'El término de búsqueda no puede superar 100 caracteres';
export const USER_ID_MESSAGE = 'El ID de usuario debe ser un UUID válido';
export const ROLE_ID_MESSAGE = 'El ID del rol debe ser un UUID válido';

const GO_INT = /^[+-]?\d+$/;

/**
 * strconv.Atoi: entero decimal con signo opcional. Devuelve undefined si la cadena está vacía
 * (valor por defecto) y añade el issue indicado si no es un entero válido.
 */
function readInt(
  raw: string | undefined,
  notIntMessage: string,
  ctx: z.RefinementCtx,
): number | undefined {
  if (raw === undefined || raw === '') return undefined;
  const value = Number(raw);
  if (!GO_INT.test(raw) || !Number.isSafeInteger(value)) {
    ctx.addIssue({ code: 'custom', message: notIntMessage });
    return undefined;
  }
  return value;
}

/**
 * Express entrega un array si el parámetro se repite; Go (q.Get) usa siempre el primero.
 */
const firstQueryValue = (raw: unknown): unknown =>
  Array.isArray(raw) ? raw[0] : raw;

/**
 * GET /members?page&limit&search. Mismo orden de issues que el Go: page, limit, search.
 * Los valores por defecto son page=1, limit=20 y search="".
 */
export const ListMembersQuerySchema = z.object({
  page: z
    .preprocess(
      firstQueryValue,
      z.string({ error: PAGE_NOT_INT_MESSAGE }).optional(),
    )
    .transform((raw, ctx) => {
      const value = readInt(raw, PAGE_NOT_INT_MESSAGE, ctx);
      if (value === undefined) return 1;
      if (value <= 0) {
        ctx.addIssue({ code: 'custom', message: PAGE_NOT_POSITIVE_MESSAGE });
        return 1;
      }
      return value;
    }),
  limit: z
    .preprocess(
      firstQueryValue,
      z.string({ error: LIMIT_NOT_INT_MESSAGE }).optional(),
    )
    .transform((raw, ctx) => {
      const value = readInt(raw, LIMIT_NOT_INT_MESSAGE, ctx);
      if (value === undefined) return 20;
      if (value <= 0) {
        ctx.addIssue({ code: 'custom', message: LIMIT_NOT_POSITIVE_MESSAGE });
        return 20;
      }
      if (value > 100) {
        ctx.addIssue({ code: 'custom', message: LIMIT_MAX_MESSAGE });
        return 20;
      }
      return value;
    }),
  search: z
    .preprocess(firstQueryValue, z.string().optional())
    .transform((raw, ctx) => {
      const search = (raw ?? '').trim();
      if (Array.from(search).length > 100)
        ctx.addIssue({ code: 'custom', message: SEARCH_MAX_MESSAGE });
      return search;
    }),
});

export type ListMembersQuery = z.output<typeof ListMembersQuerySchema>;

/**
 * PATCH /members/:userId. Go: DecodeJSON no estricto y luego ParseUUID(roleId) con path "roleId".
 * Ausente o null es "" y falla como UUID inválido. Un tipo incorrecto da "JSON inválido"
 * (lo resuelve JsonBodyPipe). Devuelve el roleId en forma canónica.
 */
export const UpdateMemberRoleSchema = z.object(
  {
    roleId: z
      .string({ error: JSON_INVALID_MESSAGE })
      .nullish()
      .transform((raw, ctx) => {
        try {
          return parseUuid(raw ?? '', ROLE_ID_MESSAGE);
        } catch {
          ctx.addIssue({ code: 'custom', message: ROLE_ID_MESSAGE });
          return '';
        }
      }),
  },
  { error: JSON_INVALID_MESSAGE },
);

export type UpdateMemberRoleBody = z.output<typeof UpdateMemberRoleSchema>;
