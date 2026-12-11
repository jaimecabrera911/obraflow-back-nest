import { PipeTransform } from '@nestjs/common';
import { z } from 'zod';
import { validationError } from '../http/api-error.js';

export interface ZodValidationOptions {
  /** Si true, un cuerpo vacío devuelve undefined en vez de 400 "Cuerpo JSON requerido" (equivalente a DecodeOptionalJSON). */
  allowEmptyBody?: boolean;
}

/**
 * Valida con un esquema zod. Uso: `@Body(new ZodValidationPipe(schema))`.
 * - Cuerpo vacío: 400 VALIDATION_ERROR "Datos inválidos" con details [{path:"", message:"Cuerpo JSON requerido"}].
 * - Fallo de zod: 400 con un issue por error `{ path: issue.path.join('.'), message: issue.message }`.
 * Los mensajes de zod son los que dé el esquema: los agentes de dominio deben ponerlos en español.
 * Para rechazar campos desconocidos (equivalente a strict), usa `z.strictObject()`.
 */
export class ZodValidationPipe<S extends z.ZodType> implements PipeTransform<
  unknown,
  z.output<S> | undefined
> {
  constructor(
    private readonly schema: S,
    private readonly options: ZodValidationOptions = {},
  ) {}

  transform(value: unknown): z.output<S> | undefined {
    if (value === undefined || value === null) {
      if (this.options.allowEmptyBody) return undefined;
      throw validationError('Datos inválidos', [
        { path: '', message: 'Cuerpo JSON requerido' },
      ]);
    }

    const result = this.schema.safeParse(value);
    if (result.success) return result.data as z.output<S>;

    throw validationError(
      'Datos inválidos',
      result.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    );
  }
}
