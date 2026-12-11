import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { ApiError } from '../http/api-error.js';
import { ZodValidationPipe } from './zod-validation.pipe.js';

const schema = z.object({
  name: z.string().min(1, 'El nombre es obligatorio'),
});
const strict = z.strictObject({ name: z.string() });

function errorOf(fn: () => unknown): ApiError {
  try {
    fn();
  } catch (e) {
    return e as ApiError;
  }
  throw new Error('se esperaba un error');
}

describe('ZodValidationPipe', () => {
  it('devuelve los datos validados', () => {
    expect(new ZodValidationPipe(schema).transform({ name: 'Ana' })).toEqual({
      name: 'Ana',
    });
  });

  it('cuerpo vacío -> 400 con "Cuerpo JSON requerido"', () => {
    const error = errorOf(() =>
      new ZodValidationPipe(schema).transform(undefined),
    );
    expect(error).toBeInstanceOf(ApiError);
    expect(error.getStatus()).toBe(400);
    expect(error.code).toBe('VALIDATION_ERROR');
    expect(error.message).toBe('Datos inválidos');
    expect(error.details).toEqual([
      { path: '', message: 'Cuerpo JSON requerido' },
    ]);
  });

  it('allowEmptyBody devuelve undefined sin validar', () => {
    expect(
      new ZodValidationPipe(schema, { allowEmptyBody: true }).transform(
        undefined,
      ),
    ).toBeUndefined();
  });

  it('fallo de validación -> issues con path con puntos y mensaje del esquema', () => {
    const error = errorOf(() =>
      new ZodValidationPipe(schema).transform({ name: '' }),
    );
    expect(error.code).toBe('VALIDATION_ERROR');
    expect(error.details).toEqual([
      { path: 'name', message: 'El nombre es obligatorio' },
    ]);
  });

  it('z.strictObject rechaza campos desconocidos', () => {
    const error = errorOf(() =>
      new ZodValidationPipe(strict).transform({ name: 'Ana', extra: 1 }),
    );
    expect(error.code).toBe('VALIDATION_ERROR');
    // zod v4 reporta las claves desconocidas en la raíz (path vacío) y nombra la clave en el mensaje.
    expect(error.details).toEqual([
      expect.objectContaining({
        path: '',
        message: expect.stringContaining('extra'),
      }),
    ]);
  });
});
