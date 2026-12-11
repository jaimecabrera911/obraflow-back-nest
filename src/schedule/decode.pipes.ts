import { PipeTransform } from '@nestjs/common';
import type { z } from 'zod';
import { parseUuid } from '../common/http/helpers.js';
import { validationError } from '../common/http/api-error.js';

/**
 * Equivalente a httpx.DecodeJSON(r, &dst, true). Cualquier fallo de decodificación o de forma
 * (tipo incorrecto o clave desconocida) responde como Go: un único issue con path "" y "JSON inválido".
 * El cuerpo vacío responde "Cuerpo JSON requerido".
 */
export class StrictJsonBodyPipe<S extends z.ZodType> implements PipeTransform<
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
    if (!result.success) {
      throw validationError('Datos inválidos', [
        { path: '', message: 'JSON inválido' },
      ]);
    }
    return result.data as z.output<S>;
  }
}

/** Equivalente a httpx.ParseUUID aplicado a un parámetro de ruta (issue con path "id"). */
export class UuidParamPipe implements PipeTransform<string, string> {
  constructor(private readonly message: string) {}

  transform(value: string): string {
    return parseUuid(value, this.message);
  }
}
