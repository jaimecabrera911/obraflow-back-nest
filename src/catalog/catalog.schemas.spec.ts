import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { ApiError, type ValidationIssue } from '../common/http/api-error.js';
import { ZodValidationPipe } from '../common/validation/zod-validation.pipe.js';
import {
  CreateCatalogItemBody,
  ListCatalogQuery,
  UpdateCatalogItemBody,
} from './catalog.schemas.js';

const ITEM_ID = '44444444-4444-4444-8444-444444444444';

function run<T>(schema: z.ZodType, value: unknown): T {
  return new ZodValidationPipe(schema).transform(value) as T;
}

function issuesOf(schema: z.ZodType, value: unknown): ValidationIssue[] {
  try {
    run(schema, value);
  } catch (err) {
    expect(err).toBeInstanceOf(ApiError);
    return (err as ApiError).details as ValidationIssue[];
  }
  throw new Error('se esperaban errores de validación');
}

describe('CreateCatalogItemBody', () => {
  it('rejects an invalid payload with the Go issues, in Go order', () => {
    // Mismo cuerpo que el caso "create validates fields" del Go.
    expect(
      issuesOf(CreateCatalogItemBody, {
        name: 'A',
        category: 'invalid',
        unit: '',
        unitCost: -5,
      }),
    ).toEqual([
      {
        path: 'name',
        message: 'El nombre debe tener entre 2 y 180 caracteres',
      },
      {
        path: 'category',
        message:
          'Categoría inválida; use material, labor, subcontract o equipment',
      },
      { path: 'unit', message: 'La unidad debe tener entre 1 y 30 caracteres' },
      { path: 'unitCost', message: 'El costo unitario no puede ser negativo' },
    ]);
  });

  it('accepts a valid payload with an explicit id and returns the normalized values', () => {
    const out = run<Record<string, unknown>>(CreateCatalogItemBody, {
      id: ITEM_ID.toUpperCase(),
      code: 'M-01',
      name: 'Cemento Gris',
      category: 'material',
      unit: 'un',
      unitCost: 3450000,
    });
    expect(out).toMatchObject({
      id: ITEM_ID,
      code: 'M-01',
      name: 'Cemento Gris',
      category: 'material',
      unit: 'un',
      unitCost: 3450000,
    });
  });

  it('reports an invalid id with the Go message, path id', () => {
    expect(
      issuesOf(CreateCatalogItemBody, {
        id: 'no-uuid',
        name: 'Arena',
        category: 'material',
        unit: 'kg',
      }),
    ).toEqual([
      { path: 'id', message: 'El ID del insumo debe ser un UUID válido' },
    ]);
  });

  it('turns an empty code or notes into null and enforces the length limits', () => {
    const out = run<Record<string, unknown>>(CreateCatalogItemBody, {
      name: 'Arena',
      category: 'material',
      unit: 'kg',
      code: '   ',
      notes: '',
    });
    expect(out.code).toBeNull();
    expect(out.notes).toBeNull();
    expect(
      issuesOf(CreateCatalogItemBody, {
        name: 'Arena',
        category: 'material',
        unit: 'kg',
        notes: 'x'.repeat(501),
      }),
    ).toEqual([{ path: 'notes', message: 'No puede superar 500 caracteres' }]);
  });

  it('counts the name in runes (2 emoji are 2 runes)', () => {
    expect(
      run<{ name: string }>(CreateCatalogItemBody, {
        name: '😀😀',
        category: 'labor',
        unit: 'dia',
      }).name,
    ).toBe('😀😀');
  });
});

describe('UpdateCatalogItemBody', () => {
  it('ignores an id sent in the body (as Go does on PUT)', () => {
    const out = run<Record<string, unknown>>(UpdateCatalogItemBody, {
      id: 'no-uuid',
      name: 'Arena',
      category: 'material',
      unit: 'kg',
      unitCost: 5000000,
    });
    expect(out).not.toHaveProperty('id');
    expect(out.unitCost).toBe(5000000);
  });

  it('treats a missing unitCost as 0, as an int64 zero value in Go', () => {
    const out = run<{ unitCost: number }>(UpdateCatalogItemBody, {
      name: 'Arena',
      category: 'material',
      unit: 'kg',
    });
    expect(out.unitCost).toBe(0);
  });
});

describe('ListCatalogQuery', () => {
  it('accepts an empty category and reports an invalid one with the list message', () => {
    expect(run(ListCatalogQuery, {})).toEqual({
      category: '',
      search: '',
      kind: '',
      groupId: '',
      supplierId: '',
      availability: '',
    });
    expect(
      issuesOf(ListCatalogQuery, { kind: 'otro', availability: 'x' }).map(
        (i) => i.path,
      ),
    ).toEqual(['kind', 'availability']);
    expect(
      issuesOf(ListCatalogQuery, {
        category: 'otros',
        search: 'a'.repeat(101),
      }),
    ).toEqual([
      { path: 'category', message: 'Categoría inválida' },
      {
        path: 'search',
        message: 'La búsqueda no puede superar 100 caracteres',
      },
    ]);
  });
});
