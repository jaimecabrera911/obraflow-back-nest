import { describe, expect, it } from 'vitest';
import { ApiError } from '../common/http/api-error.js';
import { ZodValidationPipe } from '../common/validation/zod-validation.pipe.js';
import {
  ListMembersQuerySchema,
  UpdateMemberRoleSchema,
} from './members.schemas.js';
import { JsonBodyPipe } from '../common/validation/json-body.pipe.js';

const listPipe = new ZodValidationPipe(ListMembersQuerySchema);
const rolePipe = new JsonBodyPipe(UpdateMemberRoleSchema);

function issuesOf(fn: () => unknown) {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(ApiError);
    expect((e as ApiError).code).toBe('VALIDATION_ERROR');
    return (e as ApiError).details;
  }
  return undefined;
}

describe('ListMembersQuerySchema (listMembers de members.go)', () => {
  it('usa page=1, limit=20 y search="" por defecto', () => {
    expect(listPipe.transform({})).toEqual({ page: 1, limit: 20, search: '', area: [] });
    expect(listPipe.transform({ page: '', limit: '', search: '  ' })).toEqual({
      page: 1,
      limit: 20,
      search: '',
      area: [],
    });
  });

  it('acepta valores válidos, incluido limit=100 y el signo +', () => {
    expect(
      listPipe.transform({ page: '+3', limit: '100', search: ' ana ' }),
    ).toEqual({
      page: 3,
      limit: 100,
      search: 'ana',
      area: [],
    });
  });

  it('rechaza no enteros, cero, negativos y límites fuera de rango', () => {
    expect(issuesOf(() => listPipe.transform({ page: 'abc' }))).toEqual([
      { path: 'page', message: 'La página debe ser un número entero' },
    ]);
    expect(issuesOf(() => listPipe.transform({ page: '1.5' }))).toEqual([
      { path: 'page', message: 'La página debe ser un número entero' },
    ]);
    expect(issuesOf(() => listPipe.transform({ page: '0' }))).toEqual([
      { path: 'page', message: 'La página debe ser mayor a 0' },
    ]);
    expect(issuesOf(() => listPipe.transform({ limit: '-1' }))).toEqual([
      { path: 'limit', message: 'El límite debe ser mayor a 0' },
    ]);
    expect(issuesOf(() => listPipe.transform({ limit: '101' }))).toEqual([
      { path: 'limit', message: 'El límite no puede superar 100' },
    ]);
    expect(issuesOf(() => listPipe.transform({ limit: 'x' }))).toEqual([
      { path: 'limit', message: 'El límite debe ser un número entero' },
    ]);
  });

  it('search de más de 100 caracteres (tras trim) -> error', () => {
    expect(
      issuesOf(() => listPipe.transform({ search: 'a'.repeat(101) })),
    ).toEqual([
      {
        path: 'search',
        message: 'El término de búsqueda no puede superar 100 caracteres',
      },
    ]);
  });

  it('acumula los errores en el orden page, limit, search', () => {
    expect(
      issuesOf(() =>
        listPipe.transform({
          page: '0',
          limit: '500',
          search: 'a'.repeat(101),
        }),
      ),
    ).toEqual([
      { path: 'page', message: 'La página debe ser mayor a 0' },
      { path: 'limit', message: 'El límite no puede superar 100' },
      {
        path: 'search',
        message: 'El término de búsqueda no puede superar 100 caracteres',
      },
    ]);
  });
});

describe('UpdateMemberRoleSchema (updateMemberRole de members.go)', () => {
  const ROLE = 'BBBBBBBB-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

  it('devuelve el roleId en minúsculas', () => {
    expect(rolePipe.transform({ roleId: ROLE })).toEqual({
      roleId: ROLE.toLowerCase(),
    });
  });

  it.each([
    ['ausente', {}],
    ['null', { roleId: null }],
    ['vacío', { roleId: '' }],
    ['no UUID', { roleId: 'rol-1' }],
  ])('roleId %s -> issue en path "roleId"', (_label, body) => {
    expect(issuesOf(() => rolePipe.transform(body))).toEqual([
      { path: 'roleId', message: 'El ID del rol debe ser un UUID válido' },
    ]);
  });

  it('roleId con tipo incorrecto -> "JSON inválido" con path "" (DecodeJSON de Go)', () => {
    expect(issuesOf(() => rolePipe.transform({ roleId: 7 }))).toEqual([
      { path: '', message: 'JSON inválido' },
    ]);
  });
});

describe('query repetida (q.Get de Go usa el primer valor)', () => {
  it('?page=2&page=5 usa 2; ?limit=&limit=7 usa el valor por defecto', () => {
    expect(listPipe.transform({ page: ['2', '5'], limit: ['', '7'] })).toEqual({
      page: 2,
      limit: 20,
      search: '',
      area: [],
    });
  });
});

describe('ListMembersQuerySchema area', () => {
  it('parsea CSV de áreas y rechaza valores desconocidos', () => {
    const ok = ListMembersQuerySchema.parse({ area: 'ventas, administrativa' });
    expect(ok.area).toEqual(['ventas', 'administrativa']);
    expect(ListMembersQuerySchema.safeParse({ area: 'ventas,otra' }).success).toBe(false);
  });
});
