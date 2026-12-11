import { z } from 'zod';

/**
 * Forma del cuerpo JSON (equivalente a httpx.DecodeJSON con strict = true).
 * Las reglas de negocio no están aquí: viven en schedule.validation.ts, en el mismo orden que el Go,
 * para que sólo salga un error por petición como en Go.
 *
 * Campos `string` de Go sin puntero: un `null` en el JSON se decodifica como "" (cero de Go).
 * Eso lo reproduce `text`; `nullable().optional()` reproduce httpx.Optional[T].
 */

/** string de Go no puntero: ausente o null -> "". */
const goString = z
  .string()
  .nullish()
  .transform((value) => value ?? '');

/** int de Go no puntero: ausente o null -> 0. */
const goInt = z
  .number()
  .int()
  .nullish()
  .transform((value) => value ?? 0);

/** httpx.Optional[string]: undefined = omitido, null = limpiar, valor = valor. */
const optionalString = z.string().nullable().optional();

export const SaveInputSchema = z.strictObject({
  parentId: optionalString,
  title: goString,
  chapterName: optionalString, // legado: se acepta y se ignora (la sección se retiró)
  startDate: goString,
  endDate: goString,
  progressPct: goInt,
  status: goString,
  assigneeId: optionalString,
  description: optionalString,
});

export const PatchInputSchema = z.strictObject({
  title: optionalString,
  chapterName: optionalString, // legado: se acepta; sigue contando como "campo enviado" en Go
  startDate: optionalString,
  endDate: optionalString,
  progressPct: z.number().int().nullable().optional(),
  status: optionalString,
  assigneeId: optionalString,
  description: optionalString,
});

export const MoveInputSchema = z.strictObject({
  status: goString,
  beforeId: optionalString,
});

export const CommentInputSchema = z.strictObject({
  body: goString,
});

export type SaveInput = z.infer<typeof SaveInputSchema>;
export type PatchInput = z.infer<typeof PatchInputSchema>;
export type MoveInput = z.infer<typeof MoveInputSchema>;
export type CommentInput = z.infer<typeof CommentInputSchema>;
