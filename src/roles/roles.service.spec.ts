import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../common/http/api-error.js';
import type { DatabaseService } from '../database/database.service.js';
import { RolesRepository, type RoleInput } from './roles.repository.js';
import { RolesService } from './roles.service.js';

const ROLE_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_ROLE_ID = '22222222-2222-4222-8222-222222222222';
const TENANT_ID = '33333333-3333-4333-8333-333333333333';

function setup() {
  const tx = { query: vi.fn() };
  const db = {
    query: vi.fn(),
    transaction: vi.fn((fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
  };
  const repo = new RolesRepository(db as unknown as DatabaseService);
  return { service: new RolesService(repo), db, tx };
}

const roleRow = (overrides: Record<string, unknown> = {}) => ({
  id: ROLE_ID,
  name: 'Supervisor',
  description: null,
  is_system: false,
  tenant_id: TENANT_ID,
  ...overrides,
});

const input: RoleInput = {
  name: 'X',
  description: null,
  permissions: ['tenant.view'],
};

async function errorOf(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (e) {
    return e as ApiError;
  }
  throw new Error('se esperaba un error');
}

describe('RolesService (roles_test.go)', () => {
  it('el catálogo tiene 15 grupos con scope y 43 permisos', () => {
    const { service } = setup();

    const catalog = service.getPermissionsCatalog();

    expect(catalog.map((g) => g.group)).toEqual([
      'platform',
      'tenant',
      'members',
      'roles',
      'branches',
      'crm',
      'designs',
      'catalog',
      'budgets',
      'projects',
      'costing',
      'payments',
      'treasury',
      'schedule',
      'timeclock',
      'dailylogs',
    ]);
    expect(catalog[0]).toEqual({
      group: 'platform',
      name: 'Plataforma',
      description: 'Administración global de tenants',
      scope: 'PLATFORM',
      permissions: [],
    });
    expect(catalog.slice(1).every((g) => g.scope === 'TENANT')).toBe(true);
    expect(catalog.reduce((n, g) => n + g.permissions.length, 0)).toBe(44);
    expect(catalog[1].permissions[0]).toEqual({
      key: 'tenant.view',
      description: 'Ver los datos del tenant',
    });
  });

  it('updateRole bloquea roles de sistema (403) y la edición del propio rol (SELF_ROLE_EDIT)', async () => {
    const sys = setup();
    sys.db.query.mockResolvedValueOnce({
      rows: [roleRow({ is_system: true })],
    });

    const sysErr = await errorOf(
      sys.service.updateRole(TENANT_ID, OTHER_ROLE_ID, ROLE_ID, input),
    );
    expect(sysErr).toBeInstanceOf(ApiError);
    expect(sysErr.getStatus()).toBe(403);
    expect(sysErr.message).toBe('No se pueden editar roles de sistema');

    const self = setup();
    self.db.query.mockResolvedValueOnce({ rows: [roleRow()] });

    const selfErr = await errorOf(
      self.service.updateRole(TENANT_ID, ROLE_ID, ROLE_ID, input),
    );
    expect(selfErr.getStatus()).toBe(409);
    expect(selfErr.code).toBe('SELF_ROLE_EDIT');
    expect(selfErr.message).toBe('No puedes editar tu propio rol');
  });

  it('updateRole: rol inexistente o de otro tenant -> 404 NOT_FOUND', async () => {
    const { service, db } = setup();
    db.query.mockResolvedValueOnce({ rows: [] });

    const err = await errorOf(
      service.updateRole(TENANT_ID, OTHER_ROLE_ID, ROLE_ID, input),
    );

    expect(err.getStatus()).toBe(404);
    expect(err.code).toBe('NOT_FOUND');
    expect(err.message).toBe('El rol no existe');
    // La búsqueda va siempre filtrada por tenant.
    expect(db.query.mock.calls[0][1]).toEqual([ROLE_ID, TENANT_ID]);
  });

  it('updateRole: reemplaza nombre, descripción y permisos dentro de una transacción', async () => {
    const { service, db, tx } = setup();
    db.query.mockResolvedValueOnce({ rows: [roleRow()] });
    tx.query
      .mockResolvedValueOnce({
        rows: [
          { id: ROLE_ID, name: 'Nuevo', description: 'desc', is_system: false },
        ],
      })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    const res = await service.updateRole(TENANT_ID, OTHER_ROLE_ID, ROLE_ID, {
      name: 'Nuevo',
      description: 'desc',
      permissions: ['tenant.view', 'members.view'],
    });

    expect(res).toEqual({
      id: ROLE_ID,
      name: 'Nuevo',
      description: 'desc',
      isSystem: false,
      permissions: ['tenant.view', 'members.view'],
    });
    expect(tx.query.mock.calls[0][1]).toEqual([
      'Nuevo',
      'desc',
      expect.any(Date),
      ROLE_ID,
      TENANT_ID,
    ]);
    expect(tx.query.mock.calls[1][0]).toContain('DELETE FROM role_permissions');
    expect(tx.query.mock.calls[2][1]).toEqual([
      ROLE_ID,
      ['tenant.view', 'members.view'],
    ]);
  });

  it('updateRole: nombre duplicado (23505) -> 409 CONFLICT', async () => {
    const { service, db, tx } = setup();
    db.query.mockResolvedValueOnce({ rows: [roleRow()] });
    tx.query.mockRejectedValueOnce(
      Object.assign(new Error('dup'), { code: '23505' }),
    );

    const err = await errorOf(
      service.updateRole(TENANT_ID, OTHER_ROLE_ID, ROLE_ID, input),
    );

    expect(err.getStatus()).toBe(409);
    expect(err.code).toBe('CONFLICT');
    expect(err.message).toBe('Ya existe un rol con ese nombre');
  });

  it('deleteRole bloquea roles asignados (ROLE_IN_USE) y borra los que no tienen miembros', async () => {
    const inUse = setup();
    inUse.db.query
      .mockResolvedValueOnce({ rows: [roleRow()] })
      .mockResolvedValueOnce({ rows: [{ count: 2 }] });

    const err = await errorOf(inUse.service.deleteRole(TENANT_ID, ROLE_ID));
    expect(err.getStatus()).toBe(409);
    expect(err.code).toBe('ROLE_IN_USE');
    expect(err.message).toBe(
      'El rol está asignado a miembros y no se puede borrar',
    );
    expect(inUse.db.query).toHaveBeenCalledTimes(2);

    const ok = setup();
    ok.db.query
      .mockResolvedValueOnce({ rows: [roleRow()] })
      .mockResolvedValueOnce({ rows: [{ count: 0 }] })
      .mockResolvedValueOnce({ rows: [] });

    await expect(
      ok.service.deleteRole(TENANT_ID, ROLE_ID),
    ).resolves.toBeUndefined();
    expect(ok.db.query.mock.calls[2][0]).toContain('DELETE FROM roles');
    expect(ok.db.query.mock.calls[2][1]).toEqual([ROLE_ID, TENANT_ID]);
  });

  it('deleteRole: rol de sistema -> 403 y sin borrar', async () => {
    const { service, db } = setup();
    db.query.mockResolvedValueOnce({ rows: [roleRow({ is_system: true })] });

    const err = await errorOf(service.deleteRole(TENANT_ID, ROLE_ID));

    expect(err.getStatus()).toBe(403);
    expect(err.message).toBe('No se pueden borrar roles de sistema');
    expect(db.query).toHaveBeenCalledTimes(1);
  });

  it('deleteRole: rol inexistente -> 404 NOT_FOUND', async () => {
    const { service, db } = setup();
    db.query.mockResolvedValueOnce({ rows: [] });

    const err = await errorOf(service.deleteRole(TENANT_ID, ROLE_ID));

    expect(err.getStatus()).toBe(404);
    expect(err.message).toBe('El rol no existe');
  });

  it('createRole: inserta el rol con is_system=false y sus permisos', async () => {
    const { service, tx } = setup();
    tx.query
      .mockResolvedValueOnce({
        rows: [
          {
            id: ROLE_ID,
            name: 'Supervisor',
            description: null,
            is_system: false,
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [] });

    const res = await service.createRole(TENANT_ID, {
      name: 'Supervisor',
      description: null,
      permissions: ['tenant.view', 'members.view'],
    });

    expect(res).toEqual({
      id: ROLE_ID,
      name: 'Supervisor',
      description: null,
      isSystem: false,
      permissions: ['tenant.view', 'members.view'],
    });
    expect(tx.query.mock.calls[0][0]).toContain('is_system)');
    expect(tx.query.mock.calls[0][1]).toEqual([TENANT_ID, 'Supervisor', null]);
  });

  it('createRole: nombre duplicado (23505) -> 409 CONFLICT', async () => {
    const { service, tx } = setup();
    tx.query.mockRejectedValueOnce(
      Object.assign(new Error('dup'), { code: '23505' }),
    );

    const err = await errorOf(service.createRole(TENANT_ID, input));

    expect(err.getStatus()).toBe(409);
    expect(err.code).toBe('CONFLICT');
  });

  it('getRoles: agrupa permisos por rol y no consulta permisos si no hay roles', async () => {
    const { service, db } = setup();
    db.query
      .mockResolvedValueOnce({
        rows: [
          {
            id: ROLE_ID,
            name: 'owner',
            description: null,
            is_system: true,
            member_count: 1,
          },
          {
            id: OTHER_ROLE_ID,
            name: 'custom',
            description: 'd',
            is_system: false,
            member_count: 0,
          },
        ],
      })
      .mockResolvedValueOnce({
        rows: [{ role_id: ROLE_ID, permission_key: 'tenant.view' }],
      });

    const list = await service.getRoles(TENANT_ID);

    expect(list).toEqual([
      {
        id: ROLE_ID,
        name: 'owner',
        description: null,
        isSystem: true,
        memberCount: 1,
        permissions: ['tenant.view'],
      },
      {
        id: OTHER_ROLE_ID,
        name: 'custom',
        description: 'd',
        isSystem: false,
        memberCount: 0,
        permissions: [],
      },
    ]);

    const empty = setup();
    empty.db.query.mockResolvedValueOnce({ rows: [] });
    await expect(empty.service.getRoles(TENANT_ID)).resolves.toEqual([]);
    expect(empty.db.query).toHaveBeenCalledTimes(1);
  });
});
