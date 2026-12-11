import { describe, expect, it } from 'vitest';
import { ApiError } from '../common/http/api-error.js';
import { RoleBodySchema } from './roles.schemas.js';
import { JsonBodyPipe } from '../common/validation/json-body.pipe.js';

const pipe = new JsonBodyPipe(RoleBodySchema);

function issuesOf(body: unknown) {
  try {
    pipe.transform(body);
  } catch (e) {
    expect(e).toBeInstanceOf(ApiError);
    expect((e as ApiError).getStatus()).toBe(400);
    expect((e as ApiError).code).toBe('VALIDATION_ERROR');
    return (e as ApiError).details;
  }
  return undefined;
}

const valid = { name: 'Supervisor de obra', permissions: ['tenant.view'] };

describe('RoleBodySchema (parseRoleBody de roles.go)', () => {
  it('acepta un rol válido, recorta el nombre y deja la descripción en null si falta', () => {
    expect(
      pipe.transform({ name: '  Supervisor  ', permissions: ['tenant.view'] }),
    ).toEqual({
      name: 'Supervisor',
      description: null,
      permissions: ['tenant.view'],
    });
  });

  it.each([
    ['nombre de 1 carácter', { ...valid, name: 'A' }],
    ['nombre vacío', { ...valid, name: '' }],
    ['nombre ausente', { permissions: ['tenant.view'] }],
  ])('%s -> mensaje de mínimo', (_label, body) => {
    expect(issuesOf(body)).toEqual([
      { path: 'name', message: 'El nombre debe tener al menos 2 caracteres' },
    ]);
  });

  it('nombre de 51 caracteres -> mensaje de máximo 50; 50 caracteres es válido', () => {
    expect(issuesOf({ ...valid, name: 'a'.repeat(51) })).toEqual([
      { path: 'name', message: 'El nombre no puede superar 50 caracteres' },
    ]);
    expect(
      pipe.transform({ ...valid, name: 'a'.repeat(50) })?.name,
    ).toHaveLength(50);
  });

  it('descripción de más de 200 caracteres -> error; null y ausente son válidos', () => {
    expect(issuesOf({ ...valid, description: 'a'.repeat(201) })).toEqual([
      {
        path: 'description',
        message: 'La descripción no puede superar 200 caracteres',
      },
    ]);
    expect(
      pipe.transform({ ...valid, description: null })?.description,
    ).toBeNull();
    expect(pipe.transform(valid)?.description).toBeNull();
  });

  it('descripción con espacios se recorta; "" se conserva como cadena vacía (no null)', () => {
    expect(
      pipe.transform({ ...valid, description: '  Consulta  ' })?.description,
    ).toBe('Consulta');
    expect(pipe.transform({ ...valid, description: '' })?.description).toBe('');
  });

  it('tipo incorrecto en name, description o permissions -> un único "JSON inválido" con path ""', () => {
    const expected = [{ path: '', message: 'JSON inválido' }];
    expect(issuesOf({ name: 5, permissions: ['tenant.view'] })).toEqual(
      expected,
    );
    expect(issuesOf({ ...valid, description: 12 })).toEqual(expected);
    expect(issuesOf({ name: 'Rol', permissions: 'tenant.view' })).toEqual(
      expected,
    );
    expect(issuesOf({ name: 1, description: 2, permissions: [3] })).toEqual(
      expected,
    );
  });

  it('un elemento null en permissions es "" (como Go) y da permiso desconocido', () => {
    expect(issuesOf({ name: 'Rol', permissions: [null] })).toEqual([
      { path: 'permissions', message: 'Permiso desconocido: ' },
    ]);
  });

  it('cuerpo null o vacío -> "Cuerpo JSON requerido" (pipe del core)', () => {
    expect(issuesOf(null)).toEqual([
      { path: '', message: 'Cuerpo JSON requerido' },
    ]);
  });

  it('name de 2 y 50 emojis cuenta runas, no unidades UTF-16', () => {
    expect(pipe.transform({ ...valid, name: '😀😀' })?.name).toBe('😀😀');
    expect(issuesOf({ ...valid, name: '😀'.repeat(51) })).toEqual([
      { path: 'name', message: 'El nombre no puede superar 50 caracteres' },
    ]);
  });

  it('permissions vacío, ausente o null -> "Debe incluir al menos un permiso"', () => {
    const expected = [
      { path: 'permissions', message: 'Debe incluir al menos un permiso' },
    ];
    expect(issuesOf({ name: 'Rol', permissions: [] })).toEqual(expected);
    expect(issuesOf({ name: 'Rol' })).toEqual(expected);
    expect(issuesOf({ name: 'Rol', permissions: null })).toEqual(expected);
  });

  it('clave de permiso inexistente -> "Permiso desconocido: <clave>"', () => {
    expect(issuesOf({ name: 'Rol', permissions: ['obras.delete'] })).toEqual([
      { path: 'permissions', message: 'Permiso desconocido: obras.delete' },
    ]);
  });

  it('permisos duplicados -> "No se permiten permisos duplicados"', () => {
    expect(
      issuesOf({ name: 'Rol', permissions: ['tenant.view', 'tenant.view'] }),
    ).toEqual([
      { path: 'permissions', message: 'No se permiten permisos duplicados' },
    ]);
  });

  it('desconocido antes de un duplicado: primero el desconocido, luego el duplicado (como Go)', () => {
    expect(
      issuesOf({
        name: 'Rol',
        permissions: ['tenant.view', 'tenant.view', 'obras.delete', 'x'],
      }),
    ).toEqual([
      { path: 'permissions', message: 'Permiso desconocido: obras.delete' },
      { path: 'permissions', message: 'No se permiten permisos duplicados' },
    ]);
  });

  it('varios errores a la vez salen en el orden de Go: name, description, permissions', () => {
    expect(
      issuesOf({ name: 'A', description: 'a'.repeat(201), permissions: [] }),
    ).toEqual([
      { path: 'name', message: 'El nombre debe tener al menos 2 caracteres' },
      {
        path: 'description',
        message: 'La descripción no puede superar 200 caracteres',
      },
      { path: 'permissions', message: 'Debe incluir al menos un permiso' },
    ]);
  });
});
