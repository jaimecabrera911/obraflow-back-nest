import { z } from 'zod';
import { parseUuid } from '../../common/http/helpers.js';
import { CATALOG_KINDS } from '../catalog.schemas.js';

const ID_MESSAGE = 'El ID del grupo debe ser un UUID válido';
export const parseGroupId = (raw: string): string => parseUuid(raw, ID_MESSAGE);

const nullableUuid = z
  .string({ error: 'JSON inválido' })
  .nullish()
  .transform((raw, ctx) => {
    if (raw === undefined) return undefined;
    if (raw === null || raw.trim() === '') return null;
    try {
      return parseUuid(raw, ID_MESSAGE);
    } catch {
      ctx.addIssue({ code: 'custom', message: ID_MESSAGE });
      return z.NEVER;
    }
  });

export const SaveGroupBody = z.object({
  name: z
    .string({ error: 'JSON inválido' })
    .trim()
    .min(1, 'El nombre debe tener entre 1 y 60 caracteres')
    .max(60, 'El nombre debe tener entre 1 y 60 caracteres'),
  // undefined = conservar al editar; null o "" = quitar el padre / aplicar a ambos tipos.
  parentId: nullableUuid,
  kind: z
    .union([z.enum(CATALOG_KINDS), z.literal('')])
    .nullish()
    .transform((k) =>
      k === undefined ? undefined : k === null || k === '' ? null : k,
    ),
  sortOrder: z
    .number({ error: 'JSON inválido' })
    .int({ error: 'JSON inválido' })
    .min(0)
    .max(10000)
    .optional(),
  isActive: z.boolean({ error: 'JSON inválido' }).optional(),
});
export type SaveGroupBodyInput = z.output<typeof SaveGroupBody>;
