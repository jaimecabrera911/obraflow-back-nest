import { describe, expect, it } from 'vitest';
import { ApiError } from '../common/http/api-error.js';
import { StrictJsonBodyPipe, UuidParamPipe } from './decode.pipes.js';
import {
  CommentInputSchema,
  MoveInputSchema,
  PatchInputSchema,
  SaveInputSchema,
} from './schedule.schemas.js';

function thrownBy(fn: () => unknown): ApiError {
  try {
    fn();
  } catch (err) {
    if (err instanceof ApiError) return err;
    throw err;
  }
  throw new Error('se esperaba un error');
}

const createPipe = new StrictJsonBodyPipe(SaveInputSchema);

describe('StrictJsonBodyPipe (httpx.DecodeJSON strict)', () => {
  it('campo desconocido: 400 con "JSON inválido" y path vacío', () => {
    const err = thrownBy(() =>
      createPipe.transform({ title: 'x', unknownField: 1 }),
    );
    expect(err.getStatus()).toBe(400);
    expect(err.details).toEqual([{ path: '', message: 'JSON inválido' }]);
  });

  it('tipo incorrecto: 400 "JSON inválido"', () => {
    const err = thrownBy(() => createPipe.transform({ title: 5 }));
    expect(err.details).toEqual([{ path: '', message: 'JSON inválido' }]);
  });

  it('cuerpo ausente: "Cuerpo JSON requerido"', () => {
    const err = thrownBy(() => createPipe.transform(undefined));
    expect(err.details).toEqual([
      { path: '', message: 'Cuerpo JSON requerido' },
    ]);
  });

  it('un valor no objeto (p. ej. texto) es JSON inválido', () => {
    const err = thrownBy(() => createPipe.transform('texto'));
    expect(err.details).toEqual([{ path: '', message: 'JSON inválido' }]);
  });

  it.each([
    [
      'raíz con capítulo',
      {
        title: 'Cimentación',
        chapterName: 'Estructura',
        startDate: '2026-01-01',
        endDate: '2026-01-10',
        progressPct: 0,
        status: 'pending',
      },
    ],
    [
      'raíz sin capítulo',
      {
        title: 'Cimentación',
        startDate: '2026-01-01',
        endDate: '2026-01-10',
        progressPct: 0,
        status: 'pending',
      },
    ],
    [
      'hijo con capítulo',
      {
        parentId: '11111111-1111-4111-8111-111111111111',
        title: 'Encofrado',
        chapterName: 'Inventado',
        startDate: '2026-01-01',
        endDate: '2026-01-10',
        progressPct: 0,
        status: 'pending',
      },
    ],
    [
      'hijo sin capítulo',
      {
        parentId: '11111111-1111-4111-8111-111111111111',
        title: 'Encofrado',
        startDate: '2026-01-01',
        endDate: '2026-01-10',
        progressPct: 0,
        status: 'pending',
      },
    ],
    [
      'hijo con capítulo null',
      {
        parentId: '11111111-1111-4111-8111-111111111111',
        title: 'Encofrado',
        chapterName: null,
        startDate: '2026-01-01',
        endDate: '2026-01-10',
        progressPct: 0,
        status: 'pending',
      },
    ],
  ])(
    'acepta el cuerpo de creación %s (compatibilidad de capítulo)',
    (_name, body) => {
      expect(() => createPipe.transform(body)).not.toThrow();
    },
  );

  it('null en campos string de Go equivale a cadena vacía (la regla de negocio decide)', () => {
    const out = createPipe.transform({
      title: null,
      startDate: null,
      endDate: null,
      status: null,
    });
    expect(out).toMatchObject({
      title: '',
      startDate: '',
      endDate: '',
      status: '',
      progressPct: 0,
    });
  });

  it('PATCH distingue omitido, null y valor', () => {
    const patch = new StrictJsonBodyPipe(PatchInputSchema);
    const out = patch.transform({ title: null, status: 'completed' });
    expect(out.title).toBeNull();
    expect(out.status).toBe('completed');
    expect(out.startDate).toBeUndefined();
  });

  it('PATCH con progressPct decimal es JSON inválido', () => {
    const patch = new StrictJsonBodyPipe(PatchInputSchema);
    expect(() => patch.transform({ progressPct: 1.5 })).toThrow(ApiError);
  });

  it('MOVE con beforeId null llega como null', () => {
    const move = new StrictJsonBodyPipe(MoveInputSchema);
    expect(move.transform({ status: 'pending', beforeId: null })).toEqual({
      status: 'pending',
      beforeId: null,
    });
  });

  it('comentario sin body llega como cadena vacía', () => {
    const comment = new StrictJsonBodyPipe(CommentInputSchema);
    expect(comment.transform({})).toEqual({ body: '' });
  });
});

describe('UuidParamPipe (httpx.ParseUUID)', () => {
  it('devuelve el UUID en minúsculas', () => {
    const pipe = new UuidParamPipe('El ID de la tarea debe ser un UUID válido');
    expect(pipe.transform('22222222-2222-4222-8222-22222222222A')).toBe(
      '22222222-2222-4222-8222-22222222222a',
    );
  });

  it('un valor inválido responde 400 con path id y el mensaje indicado', () => {
    const pipe = new UuidParamPipe('El ID de la tarea debe ser un UUID válido');
    const err = thrownBy(() => pipe.transform('no-uuid'));
    expect(err.getStatus()).toBe(400);
    expect(err.details).toEqual([
      { path: 'id', message: 'El ID de la tarea debe ser un UUID válido' },
    ]);
  });
});
