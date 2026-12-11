import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { ApiError, type ValidationIssue } from '../common/http/api-error.js';
import { ZodValidationPipe } from '../common/validation/zod-validation.pipe.js';
import {
  CreateBranchBody,
  ListBranchesQuery,
  UpdateBranchBody,
} from './branches.schemas.js';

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

describe('CreateBranchBody', () => {
  it('reports name and code in Go order, with the Go literals', () => {
    expect(issuesOf(CreateBranchBody, {})).toEqual([
      {
        path: 'name',
        message: 'El nombre debe tener entre 2 y 120 caracteres',
      },
      {
        path: 'code',
        message:
          'El código debe tener entre 2 y 20 caracteres alfanuméricos o guiones',
      },
    ]);
  });

  it('trims the name and uppercases the code', () => {
    const out = run<{ name: string; code: string }>(CreateBranchBody, {
      name: '  Sede Norte  ',
      code: ' suc-norte ',
    });
    expect(out.name).toBe('Sede Norte');
    expect(out.code).toBe('SUC-NORTE');
  });

  it('rejects codes with characters outside [A-Za-z0-9-]', () => {
    const issues = issuesOf(CreateBranchBody, {
      name: 'Norte',
      code: 'SUC_NORTE',
    });
    expect(issues).toEqual([
      {
        path: 'code',
        message:
          'El código debe tener entre 2 y 20 caracteres alfanuméricos o guiones',
      },
    ]);
  });

  it('counts the name in runes, not UTF-16 units', () => {
    const ok = 'ñ'.repeat(120);
    expect(
      run<{ name: string }>(CreateBranchBody, { name: ok, code: 'AB' }).name,
    ).toBe(ok);
    const tooLong = issuesOf(CreateBranchBody, {
      name: '😀'.repeat(121),
      code: 'AB',
    });
    expect(tooLong[0]).toEqual({
      path: 'name',
      message: 'El nombre debe tener entre 2 y 120 caracteres',
    });
  });

  it('normalizes the email and stores an empty email as null', () => {
    const out = run<{ email: string | null | undefined }>(CreateBranchBody, {
      name: 'Norte',
      code: 'NORTE',
      email: '  Norte@Constructora.COM ',
    });
    expect(out.email).toBe('norte@constructora.com');

    const empty = run<{ email: string | null | undefined }>(CreateBranchBody, {
      name: 'Norte',
      code: 'NORTE',
      email: '   ',
    });
    expect(empty.email).toBeNull();
  });

  it('rejects an invalid email with the Go message', () => {
    expect(
      issuesOf(CreateBranchBody, {
        name: 'Norte',
        code: 'NORTE',
        email: 'no-es-correo',
      }),
    ).toEqual([
      { path: 'email', message: 'El correo electrónico no es válido' },
    ]);
  });

  it('keeps explicit null optional text as null and enforces the length of phone', () => {
    const out = run<{ address?: string | null; phone?: string | null }>(
      CreateBranchBody,
      {
        name: 'Norte',
        code: 'NORTE',
        address: null,
      },
    );
    expect(out.address).toBeNull();

    expect(
      issuesOf(CreateBranchBody, {
        name: 'Norte',
        code: 'NORTE',
        phone: '1'.repeat(31),
      }),
    ).toEqual([
      { path: 'phone', message: 'El teléfono no puede superar 30 caracteres' },
    ]);
  });
});

describe('UpdateBranchBody', () => {
  it('requires at least one field, also when only name or code are null', () => {
    const message = 'Debe enviar al menos un campo para actualizar';
    expect(issuesOf(UpdateBranchBody, {})).toEqual([{ path: '', message }]);
    expect(issuesOf(UpdateBranchBody, { name: null, code: null })).toEqual([
      { path: '', message },
    ]);
  });

  it('treats an explicit null address as a field to clear', () => {
    const out = run<{ address?: string | null; name?: string }>(
      UpdateBranchBody,
      {
        address: null,
      },
    );
    expect(out.address).toBeNull();
    expect(out.name).toBeUndefined();
  });

  it('leaves fields that were not sent as undefined', () => {
    const out = run<Record<string, unknown>>(UpdateBranchBody, {
      status: 'inactive',
    });
    expect(out.status).toBe('inactive');
    expect(out.name).toBeUndefined();
    expect(out.code).toBeUndefined();
    expect(out.address).toBeUndefined();
  });

  it('rejects an unknown status with the Go message', () => {
    expect(issuesOf(UpdateBranchBody, { status: 'deleted' })).toEqual([
      { path: 'status', message: "El estado debe ser 'active' o 'inactive'" },
    ]);
  });
});

describe('ListBranchesQuery', () => {
  it('applies the defaults and treats empty values as absent', () => {
    expect(run(ListBranchesQuery, {})).toEqual({
      status: undefined,
      search: '',
      page: 1,
      limit: 20,
    });
    expect(
      run(ListBranchesQuery, { status: '', page: '', limit: '' }),
    ).toMatchObject({
      page: 1,
      limit: 20,
    });
  });

  it('reports every invalid parameter in Go order', () => {
    expect(
      issuesOf(ListBranchesQuery, {
        status: 'x',
        search: 'a'.repeat(101),
        page: '0',
        limit: '101',
      }),
    ).toEqual([
      { path: 'status', message: "El estado debe ser 'active' o 'inactive'" },
      {
        path: 'search',
        message: 'El término de búsqueda no puede superar 100 caracteres',
      },
      { path: 'page', message: 'La página debe ser un entero positivo' },
      { path: 'limit', message: 'El límite debe estar entre 1 y 100' },
    ]);
  });

  it('parses integers like strconv.Atoi and uses the first value of a repeated key', () => {
    expect(run<{ page: number }>(ListBranchesQuery, { page: '+2' }).page).toBe(
      2,
    );
    expect(
      run<{ limit: number }>(ListBranchesQuery, { limit: ['5', '6'] }).limit,
    ).toBe(5);
    expect(issuesOf(ListBranchesQuery, { page: '1.5' })).toEqual([
      { path: 'page', message: 'La página debe ser un entero positivo' },
    ]);
  });

  it('trims the search term', () => {
    expect(
      run<{ search: string }>(ListBranchesQuery, { search: '  norte ' }).search,
    ).toBe('norte');
  });
});
