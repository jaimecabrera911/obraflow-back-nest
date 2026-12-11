import { z } from 'zod';

/** Mensajes literales de tenants.go (updateCurrent y DecodeJSON). */
export const JSON_INVALID_MESSAGE = 'JSON inválido';
export const TENANT_NAME_MIN_MESSAGE =
  'El nombre debe tener al menos 2 caracteres';
export const TENANT_NAME_MAX_MESSAGE =
  'El nombre no puede superar 120 caracteres';

/**
 * PATCH /tenants/current. Go: DecodeJSON no estricto, name = TrimSpace, longitud en runas (2..120).
 * Un name ausente o null es "" y da el mensaje de mínimo, como en Go. Un tipo incorrecto da
 * "JSON inválido" (lo resuelve JsonBodyPipe). Se usa transform (no superRefine): zod 4 no ejecuta
 * refinements sobre una clave ausente.
 */
export const UpdateTenantSchema = z.object(
  {
    name: z
      .string({ error: JSON_INVALID_MESSAGE })
      .nullish()
      .transform((raw, ctx) => {
        const name = (raw ?? '').trim();
        const length = Array.from(name).length;
        if (length < 2)
          ctx.addIssue({ code: 'custom', message: TENANT_NAME_MIN_MESSAGE });
        else if (length > 120)
          ctx.addIssue({ code: 'custom', message: TENANT_NAME_MAX_MESSAGE });
        return name;
      }),
  },
  { error: JSON_INVALID_MESSAGE },
);

export type UpdateTenantBody = z.output<typeof UpdateTenantSchema>;
