import { describe, expect, it } from 'vitest';
import { ApiError } from '../common/http/api-error.js';
import {
  MAX_COMMENT_LENGTH,
  MAX_DESCRIPTION_LENGTH,
  normalizeAssignee,
  normalizeDescription,
  validateCommentBody,
  validateDate,
  validateFullInput,
} from './schedule.validation.js';

const SAMPLE_USER_ID = '33333333-3333-4333-8333-333333333333';

/** Ejecuta fn y devuelve el ApiError lanzado (falla si no lanza ApiError). */
function thrownBy(fn: () => unknown): ApiError {
  try {
    fn();
  } catch (err) {
    if (err instanceof ApiError) return err;
    throw err;
  }
  throw new Error('se esperaba un error');
}

describe('normalizeDescription', () => {
  it('omitido se mantiene sin cambios', () => {
    expect(normalizeDescription(undefined)).toBeUndefined();
  });

  it('null limpia el campo', () => {
    expect(normalizeDescription(null)).toBeNull();
  });

  it('un valor en blanco se guarda como null', () => {
    expect(normalizeDescription('   ')).toBeNull();
  });

  it('recorta el valor', () => {
    expect(normalizeDescription('  Cimentar  ')).toBe('Cimentar');
  });

  it('rechaza más de 20000 caracteres con 400 y path description', () => {
    const err = thrownBy(() =>
      normalizeDescription('a'.repeat(MAX_DESCRIPTION_LENGTH + 1)),
    );
    expect(err.getStatus()).toBe(400);
    expect(err.code).toBe('VALIDATION_ERROR');
    expect(err.details).toEqual([
      { path: 'description', message: 'Máximo 20000 caracteres' },
    ]);
  });

  it('acepta exactamente 20000 caracteres', () => {
    const value = 'a'.repeat(MAX_DESCRIPTION_LENGTH);
    expect(normalizeDescription(value)).toBe(value);
  });

  it('cuenta code points, no unidades UTF-16', () => {
    const value = '😀'.repeat(MAX_DESCRIPTION_LENGTH);
    expect(normalizeDescription(value)).toBe(value);
    expect(() => normalizeDescription(`${value}😀`)).toThrow(ApiError);
  });
});

describe('normalizeAssignee', () => {
  it('omitido no hace nada', () => {
    expect(normalizeAssignee(undefined)).toBeUndefined();
  });

  it('null se conserva para limpiar la asignación', () => {
    expect(normalizeAssignee(null)).toBeNull();
  });

  it('un UUID válido se devuelve en forma canónica', () => {
    expect(normalizeAssignee(`  ${SAMPLE_USER_ID.toUpperCase()}  `)).toBe(
      SAMPLE_USER_ID,
    );
  });

  it('un UUID inválido responde 400 con path id y el mensaje de Go', () => {
    const err = thrownBy(() => normalizeAssignee('no-es-uuid'));
    expect(err.getStatus()).toBe(400);
    expect(err.details).toEqual([
      { path: 'id', message: 'El responsable debe ser un UUID válido' },
    ]);
  });
});

describe('validateCommentBody', () => {
  it('rechaza un comentario vacío', () => {
    const err = thrownBy(() => validateCommentBody(''));
    expect(err.getStatus()).toBe(400);
    expect(err.details).toEqual([
      { path: 'body', message: 'El comentario es obligatorio' },
    ]);
  });

  it('rechaza solo espacios y saltos de línea', () => {
    expect(() => validateCommentBody('   \n\t')).toThrow(ApiError);
  });

  it('rechaza más de 2000 caracteres', () => {
    const err = thrownBy(() =>
      validateCommentBody('x'.repeat(MAX_COMMENT_LENGTH + 1)),
    );
    expect(err.details).toEqual([
      { path: 'body', message: 'Máximo 2000 caracteres' },
    ]);
  });

  it('recorta el comentario', () => {
    expect(validateCommentBody('  Falta acero  ')).toBe('Falta acero');
  });
});

describe('validateDate', () => {
  it('acepta YYYY-MM-DD con fecha real', () => {
    expect(() => validateDate('2028-02-29', 'startDate')).not.toThrow();
  });

  it.each([
    '01/01/2026',
    '2026-1-01',
    '2026-02-30',
    '2026-13-01',
    '2026-01-01T00:00:00Z',
    '',
  ])('rechaza %s con path del campo', (value) => {
    const err = thrownBy(() => validateDate(value, 'endDate'));
    expect(err.getStatus()).toBe(400);
    expect(err.details).toEqual([
      { path: 'endDate', message: 'Debe usar el formato YYYY-MM-DD' },
    ]);
  });
});

describe('validateFullInput', () => {
  const valid = {
    title: 'Cimentación',
    startDate: '2026-01-01',
    endDate: '2026-01-10',
    progressPct: 25,
    status: 'in_progress',
  };

  it('acepta una tarea válida', () => {
    expect(() => validateFullInput(valid)).not.toThrow();
  });

  it.each([
    ['título vacío', { title: '   ' }, 'title', 'El título es obligatorio'],
    [
      'fecha inicial inválida',
      { startDate: '01/01/2026' },
      'startDate',
      'Debe usar el formato YYYY-MM-DD',
    ],
    [
      'fecha final inválida',
      { endDate: '2026-01-x' },
      'endDate',
      'Debe usar el formato YYYY-MM-DD',
    ],
    [
      'fechas invertidas',
      { startDate: '2026-01-03', endDate: '2026-01-02' },
      'endDate',
      'La fecha final debe ser mayor o igual a la inicial',
    ],
    [
      'progreso 101',
      { progressPct: 101 },
      'progressPct',
      'Debe estar entre 0 y 100',
    ],
    [
      'progreso negativo',
      { progressPct: -1 },
      'progressPct',
      'Debe estar entre 0 y 100',
    ],
    ['estado desconocido', { status: 'done' }, 'status', 'Estado no válido'],
  ])('%s', (_name, override, path, message) => {
    const err = thrownBy(() => validateFullInput({ ...valid, ...override }));
    expect(err.getStatus()).toBe(400);
    expect(err.details).toEqual([{ path, message }]);
  });
});
