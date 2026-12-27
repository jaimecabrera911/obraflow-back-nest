import { z } from 'zod';
import { isValidPermission } from '../auth/permissions.js';

/** Mensajes literales de roles.go (parseRoleBody, DecodeJSON y el id de la ruta). */
export const JSON_INVALID_MESSAGE = 'JSON inválido';
export const ROLE_NAME_MIN_MESSAGE =
  'El nombre debe tener al menos 2 caracteres';
export const ROLE_NAME_MAX_MESSAGE = 'El nombre no puede superar 50 caracteres';
export const ROLE_DESCRIPTION_MAX_MESSAGE =
  'La descripción no puede superar 200 caracteres';
export const ROLE_PERMISSIONS_EMPTY_MESSAGE =
  'Debe incluir al menos un permiso';
export const ROLE_PERMISSION_UNKNOWN_PREFIX = 'Permiso desconocido: ';
export const ROLE_PERMISSIONS_DUPLICATE_MESSAGE =
  'No se permiten permisos duplicados';
export const ROLE_ID_MESSAGE = 'El ID debe ser un UUID válido';

/**
 * Cuerpo de POST y PATCH /roles. Mismo orden de issues que parseRoleBody: name, description,
 * permissions. Un tipo incorrecto da "JSON inválido" (lo resuelve JsonBodyPipe). Se usa
 * transform en vez de superRefine: zod 4 no ejecuta refinements sobre una clave ausente.
 * Un null en un elemento de permissions es "" (como Go), y da "Permiso desconocido: ".
 */
export const RoleBodySchema = z.object(
  {
    name: z
      .string({ error: JSON_INVALID_MESSAGE })
      .nullish()
      .transform((raw, ctx) => {
        const name = (raw ?? '').trim();
        const length = Array.from(name).length;
        if (length < 2)
          ctx.addIssue({ code: 'custom', message: ROLE_NAME_MIN_MESSAGE });
        else if (length > 50)
          ctx.addIssue({ code: 'custom', message: ROLE_NAME_MAX_MESSAGE });
        return name;
      }),
    description: z
      .string({ error: JSON_INVALID_MESSAGE })
      .nullish()
      .transform((raw, ctx) => {
        if (raw === null || raw === undefined) return null;
        const description = raw.trim();
        if (Array.from(description).length > 200)
          ctx.addIssue({
            code: 'custom',
            message: ROLE_DESCRIPTION_MAX_MESSAGE,
          });
        return description;
      }),
    permissions: z
      .array(
        z
          .string({ error: JSON_INVALID_MESSAGE })
          .nullish()
          .transform((permission) => permission ?? ''),
        { error: JSON_INVALID_MESSAGE },
      )
      .nullish()
      .transform((permissions, ctx): string[] => {
        if (!permissions || permissions.length === 0) {
          ctx.addIssue({
            code: 'custom',
            message: ROLE_PERMISSIONS_EMPTY_MESSAGE,
          });
          return [];
        }
        // Igual que Go: al primer permiso desconocido se corta el bucle, pero
        // el aviso de duplicados se añade si ya había un repetido antes.
        const seen = new Set<string>();
        let duplicated = false;
        for (const permission of permissions) {
          if (!isValidPermission(permission)) {
            ctx.addIssue({
              code: 'custom',
              message: ROLE_PERMISSION_UNKNOWN_PREFIX + permission,
            });
            break;
          }
          if (seen.has(permission)) duplicated = true;
          seen.add(permission);
        }
        if (duplicated)
          ctx.addIssue({
            code: 'custom',
            message: ROLE_PERMISSIONS_DUPLICATE_MESSAGE,
          });
        return permissions;
      }),
  },
  { error: JSON_INVALID_MESSAGE },
);

export type RoleBody = z.output<typeof RoleBodySchema>;

export type RolePatch = { toggle: true; active: boolean } | { toggle: false; role: RoleBody; active?: boolean };

const ActiveSchema = z.boolean({ error: JSON_INVALID_MESSAGE });

/** PATCH: solo `{ active }` activa o desactiva; con nombre o permisos es la edición completa. */
export const RolePatchSchema = z.unknown().transform((raw, ctx): RolePatch => {
  const body = typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
  let active: boolean | undefined;
  if (body && body.active !== undefined) {
    const parsed = ActiveSchema.safeParse(body.active);
    if (!parsed.success) {
      ctx.addIssue({ code: 'custom', message: JSON_INVALID_MESSAGE });
      return z.NEVER;
    }
    active = parsed.data;
    if (!('name' in body) && !('description' in body) && !('permissions' in body)) return { toggle: true, active };
  }
  const role = RoleBodySchema.safeParse(raw);
  if (!role.success) {
    for (const issue of role.error.issues) ctx.addIssue({ code: 'custom', message: issue.message, path: issue.path });
    return z.NEVER;
  }
  return { toggle: false, role: role.data, ...(active === undefined ? {} : { active }) };
});
