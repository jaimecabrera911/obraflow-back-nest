import type { PipeTransform } from '@nestjs/common';
import type { z } from 'zod';
import { validationError } from '../http/api-error.js';

const JSON_INVALID_MESSAGE = 'JSON inválido';

/**
 * Equivalente a httpx.DecodeJSON(r, &dst, false) + validación de Go. Un tipo incorrecto en
 * cualquier campo da un único issue { path: "", message: "JSON inválido" }, no un issue por campo.
 * Un cuerpo vacío o null da "Cuerpo JSON requerido". Los campos desconocidos se ignoran.
 */
export class JsonBodyPipe<S extends z.ZodType> implements PipeTransform<
  unknown,
  z.output<S>
> {
  constructor(private readonly schema: S) {}

  transform(value: unknown): z.output<S> {
    if (value === undefined || value === null) {
      throw validationError('Datos inválidos', [
        { path: '', message: 'Cuerpo JSON requerido' },
      ]);
    }
    const result = this.schema.safeParse(value);
    if (result.success) return result.data as z.output<S>;

    if (result.error.issues.some((i) => i.message === JSON_INVALID_MESSAGE))
      throw validationError('Datos inválidos', [
        { path: '', message: JSON_INVALID_MESSAGE },
      ]);
    throw validationError(
      'Datos inválidos',
      result.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    );
  }
}
