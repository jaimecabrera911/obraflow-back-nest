import { z } from 'zod';
import { parseUuid, validateEmail } from '../common/http/helpers.js';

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
  // CSV de áreas: ?area=ventas,administrativa. Vacío = sin filtro.
  area: z
    .preprocess(firstQueryValue, z.string().optional())
    .transform((raw, ctx): MemberArea[] => {
      const parts = (raw ?? '')
        .split(',')
        .map((p) => p.trim())
        .filter((p) => p !== '');
      const valid = parts.filter((p): p is MemberArea =>
        (MEMBER_AREAS as readonly string[]).includes(p),
      );
      if (valid.length !== parts.length)
        ctx.addIssue({ code: 'custom', message: AREA_MESSAGE });
      return valid;
    }),
});

export type ListMembersQuery = z.output<typeof ListMembersQuerySchema>;

export const MEMBER_AREAS = ['administrativa', 'ventas', 'mano_de_obra'] as const;
/** Áreas que pueden ser responsables de un trato del CRM. */
export const CRM_ASSIGNEE_AREAS = ['ventas', 'administrativa'] as const;
export type MemberArea = (typeof MEMBER_AREAS)[number];
export const AREA_MESSAGE =
  'El área debe ser administrativa, ventas o mano_de_obra';

const areaField = z
  .enum(MEMBER_AREAS, { error: AREA_MESSAGE })
  .nullish()
  .transform((v) => v ?? null);

export const DOCUMENT_TYPES = ['CC', 'CE', 'NIT', 'PASAPORTE', 'TI'] as const;

const optionalTrimmed = (max = 120) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v && v.length > 0 ? v : null));

export const CreateMemberSchema = z
  .object({
    primerNombre: z
      .string({ error: 'El primer nombre es obligatorio' })
      .trim()
      .min(2, 'El primer nombre debe tener al menos 2 caracteres')
      .max(60),
    segundoNombre: optionalTrimmed(60),
    primerApellido: z
      .string({ error: 'El primer apellido es obligatorio' })
      .trim()
      .min(2, 'El primer apellido debe tener al menos 2 caracteres')
      .max(60),
    segundoApellido: optionalTrimmed(60),
    tipoDocumento: z
      .string({ error: 'El tipo de documento es obligatorio' })
      .trim()
      .min(1, 'El tipo de documento es obligatorio')
      .max(20, 'Tipo de documento inválido'),
    numeroDocumento: z
      .string({ error: 'El número de documento es obligatorio' })
      .trim()
      .min(4, 'El número de documento debe tener al menos 4 caracteres')
      .max(30),
    razonSocial: optionalTrimmed(150),
    email: z
      .string()
      .trim()
      .nullish()
      .transform((raw, ctx) => {
        if (!raw) return null;
        const normalized = validateEmail(raw);
        if (normalized === null) {
          ctx.addIssue({ code: 'custom', message: 'Email inválido' });
          return z.NEVER;
        }
        return normalized;
      }),
    telefono: optionalTrimmed(30),
    roleId: z
      .string({ error: ROLE_ID_MESSAGE })
      .transform((val) => parseUuid(val, ROLE_ID_MESSAGE)),
    area: areaField,
    matriculaProfesional: optionalTrimmed(80),
    especialidad: optionalTrimmed(120),
    departamentoId: optionalTrimmed(64),
    ciudadId: optionalTrimmed(64),
    direccion: optionalTrimmed(200),
    firmaUrl: optionalTrimmed(500),
    activo: z.boolean().optional().default(true),
    sendInvitation: z.boolean().optional().default(true),
  })
  .strict();

export type CreateMemberBody = z.output<typeof CreateMemberSchema>;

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

export const UpdateMemberProfileSchema = z
  .object({
    primerNombre: z
      .string({ error: 'El primer nombre es obligatorio' })
      .trim()
      .min(2, 'El primer nombre debe tener al menos 2 caracteres')
      .max(60),
    segundoNombre: optionalTrimmed(60),
    primerApellido: z
      .string({ error: 'El primer apellido es obligatorio' })
      .trim()
      .min(2, 'El primer apellido debe tener al menos 2 caracteres')
      .max(60),
    segundoApellido: optionalTrimmed(60),
    tipoDocumento: z
      .string({ error: 'El tipo de documento es obligatorio' })
      .trim()
      .min(1, 'El tipo de documento es obligatorio')
      .max(20, 'Tipo de documento inválido'),
    numeroDocumento: z
      .string({ error: 'El número de documento es obligatorio' })
      .trim()
      .min(4, 'El número de documento debe tener al menos 4 caracteres')
      .max(30),
    razonSocial: optionalTrimmed(150),
    email: z
      .string()
      .trim()
      .nullish()
      .transform((raw, ctx) => {
        if (!raw) return null;
        const normalized = validateEmail(raw);
        if (normalized === null) {
          ctx.addIssue({ code: 'custom', message: 'Email inválido' });
          return z.NEVER;
        }
        return normalized;
      }),
    telefono: optionalTrimmed(30),
    roleId: z
      .string({ error: ROLE_ID_MESSAGE })
      .transform((val) => parseUuid(val, ROLE_ID_MESSAGE))
      .optional(),
    // undefined = no cambia; null = limpia el área.
    area: z.enum(MEMBER_AREAS, { error: AREA_MESSAGE }).nullable().optional(),
    matriculaProfesional: optionalTrimmed(80),
    especialidad: optionalTrimmed(120),
    departamentoId: optionalTrimmed(64),
    ciudadId: optionalTrimmed(64),
    direccion: optionalTrimmed(200),
    firmaUrl: optionalTrimmed(500),
    activo: z.boolean().optional(),
  })
  .strict();

export type UpdateMemberProfileBody = z.output<typeof UpdateMemberProfileSchema>;

export const UpdateMemberStatusSchema = z
  .object({
    activo: z.boolean({ error: 'El estado activo debe ser booleano' }),
  })
  .strict();

export type UpdateMemberStatusBody = z.output<typeof UpdateMemberStatusSchema>;
