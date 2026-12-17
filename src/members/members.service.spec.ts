import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../common/http/api-error.js';
import type { DatabaseService } from '../database/database.service.js';
import { AuthContext } from '../security/auth-context.js';
import { MembersRepository } from './members.repository.js';
import { MembersService } from './members.service.js';

const TENANT = 't1';
const SELF = 'u-self';
const SELF_ROLE = 'r-self';
const TARGET = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ROLE_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const adminAuth = (perms: string[] = ['members.update_role']) =>
  new AuthContext(SELF, TENANT, 's1', SELF_ROLE, new Set(perms));

function setup() {
  const tx = { query: vi.fn() };
  const db = {
    query: vi.fn(),
    transaction: vi.fn((fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
  };
  const repo = new MembersRepository(db as unknown as DatabaseService);
  return { service: new MembersService(repo), db, tx };
}

/** Fila de findMember (membresía + usuario + rol). */
const memberRow = (userId: string, roleName: string, roleId = 'r-x') => ({
  user_id: userId,
  name: 'Luis',
  email: 'luis@acme.com',
  role_id: roleId,
  role_name: roleName,
  is_system: false,
  created_at: '2026-12-10 09:22:31+00',
});

async function errorOf(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (e) {
    return e as ApiError;
  }
  throw new Error('se esperaba un error');
}

describe('MembersService (members_test.go)', () => {
  it('no permite cambiarse el rol a uno mismo, cambiar el del owner ni asignar owner', async () => {
    const self = setup();
    self.db.query.mockResolvedValueOnce({ rows: [memberRow(SELF, 'admin')] });
    const selfErr = await errorOf(
      self.service.updateRole(adminAuth(), SELF, ROLE_ID),
    );
    expect(selfErr).toBeInstanceOf(ApiError);
    expect(selfErr.getStatus()).toBe(409);
    expect(selfErr.code).toBe('CONFLICT');
    expect(selfErr.message).toBe('No puedes cambiar tu propio rol');

    const owner = setup();
    owner.db.query.mockResolvedValueOnce({
      rows: [memberRow(TARGET, 'owner')],
    });
    const ownerErr = await errorOf(
      owner.service.updateRole(adminAuth(), TARGET, ROLE_ID),
    );
    expect(ownerErr.code).toBe('LAST_OWNER');
    expect(ownerErr.getStatus()).toBe(409);
    expect(ownerErr.message).toBe(
      'No se puede modificar el rol del propietario',
    );

    const assign = setup();
    assign.db.query
      .mockResolvedValueOnce({ rows: [memberRow(TARGET, 'member')] })
      .mockResolvedValueOnce({ rows: [{ id: 'r-own', name: 'owner' }] });
    const assignErr = await errorOf(
      assign.service.updateRole(adminAuth(), TARGET, 'r-own'),
    );
    expect(assignErr.getStatus()).toBe(400);
    expect(assignErr.code).toBe('VALIDATION_ERROR');
    expect(assignErr.message).toBe('No se puede asignar el rol owner');
  });

  it('updateRole: miembro de otro tenant o inexistente -> 404 NOT_FOUND, buscando solo en el tenant activo', async () => {
    const { service, db } = setup();
    db.query.mockResolvedValueOnce({ rows: [] });

    const err = await errorOf(service.updateRole(adminAuth(), TARGET, ROLE_ID));

    expect(err.getStatus()).toBe(404);
    expect(err.code).toBe('NOT_FOUND');
    expect(err.message).toBe('Miembro no encontrado');
    expect(db.query.mock.calls[0][1]).toEqual([TENANT, TARGET]);
  });

  it('updateRole: rol destino inexistente -> 404 "Rol no encontrado"', async () => {
    const { service, db } = setup();
    db.query
      .mockResolvedValueOnce({ rows: [memberRow(TARGET, 'member')] })
      .mockResolvedValueOnce({ rows: [] });

    const err = await errorOf(service.updateRole(adminAuth(), TARGET, ROLE_ID));

    expect(err.getStatus()).toBe(404);
    expect(err.message).toBe('Rol no encontrado');
  });

  it('updateRole: cambia el rol en una transacción y devuelve el miembro', async () => {
    const { service, db, tx } = setup();
    db.query
      .mockResolvedValueOnce({ rows: [memberRow(TARGET, 'member')] })
      .mockResolvedValueOnce({ rows: [{ id: ROLE_ID, name: 'Supervisor' }] });
    tx.query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({
      rows: [
        {
          user_id: TARGET,
          user_name: 'Luis',
          email: 'luis@acme.com',
          role_id: ROLE_ID,
          role_name: 'Supervisor',
          created_at: '2026-12-10 09:22:31.5+00',
        },
      ],
    });

    const res = await service.updateRole(adminAuth(), TARGET, ROLE_ID);

    expect(res).toEqual({
      userId: TARGET,
      name: 'Luis',
      email: 'luis@acme.com',
      role: { id: ROLE_ID, name: 'Supervisor' },
      area: null,
      joinedAt: '2026-12-10T09:22:31.5Z',
    });
    expect(tx.query.mock.calls[0][1]).toEqual([
      ROLE_ID,
      expect.any(Date),
      TENANT,
      TARGET,
    ]);
  });

  it('deleteMember exige members.remove para quitar a otro', async () => {
    const { service, db } = setup();

    const err = await errorOf(
      service.deleteMember(adminAuth(['members.update_role']), TARGET),
    );

    expect(err).toBeInstanceOf(ApiError);
    expect(err.getStatus()).toBe(403);
    expect(err.code).toBe('FORBIDDEN');
    expect(err.message).toBe('No tienes los permisos necesarios');
    expect(db.query).not.toHaveBeenCalled();
  });

  it('deleteMember permite salir del tenant sin permisos (204)', async () => {
    const { service, db } = setup();
    db.query
      .mockResolvedValueOnce({ rows: [memberRow(SELF, 'member')] })
      .mockResolvedValueOnce({ rows: [] });

    await expect(
      service.deleteMember(adminAuth([]), SELF),
    ).resolves.toBeUndefined();
    expect(db.query.mock.calls[1][0]).toContain('DELETE FROM memberships');
    expect(db.query.mock.calls[1][1]).toEqual([TENANT, SELF]);
  });

  it('deleteMember: nadie quita al owner, ni con members.remove ni saliendo él mismo', async () => {
    const other = setup();
    other.db.query.mockResolvedValueOnce({
      rows: [memberRow(TARGET, 'owner')],
    });
    const err = await errorOf(
      other.service.deleteMember(adminAuth(['members.remove']), TARGET),
    );
    expect(err.getStatus()).toBe(409);
    expect(err.code).toBe('LAST_OWNER');
    expect(err.message).toBe('No se puede eliminar al propietario del tenant');

    const self = setup();
    self.db.query.mockResolvedValueOnce({ rows: [memberRow(SELF, 'owner')] });
    const selfErr = await errorOf(
      self.service.deleteMember(adminAuth([]), SELF),
    );
    expect(selfErr.code).toBe('LAST_OWNER');
    expect(self.db.query).toHaveBeenCalledTimes(1);
  });

  it('deleteMember con members.remove quita a otro miembro', async () => {
    const { service, db } = setup();
    db.query
      .mockResolvedValueOnce({ rows: [memberRow(TARGET, 'member')] })
      .mockResolvedValueOnce({ rows: [] });

    await expect(
      service.deleteMember(adminAuth(['members.remove']), TARGET),
    ).resolves.toBeUndefined();
    expect(db.query.mock.calls[1][1]).toEqual([TENANT, TARGET]);
  });

  it('deleteMember: miembro inexistente -> 404', async () => {
    const { service, db } = setup();
    db.query.mockResolvedValueOnce({ rows: [] });

    const err = await errorOf(
      service.deleteMember(adminAuth(['members.remove']), TARGET),
    );

    expect(err.getStatus()).toBe(404);
    expect(err.message).toBe('Miembro no encontrado');
  });

  it('listMembers sin búsqueda pagina con OFFSET y calcula totalPages', async () => {
    const { service, db } = setup();
    db.query
      .mockResolvedValueOnce({ rows: [{ total: 45 }] })
      .mockResolvedValueOnce({ rows: [] });

    const res = await service.listMembers(adminAuth(), {
      page: 2,
      limit: 20,
      search: '',
      area: [],
    });

    expect(res).toEqual({
      data: [],
      meta: { page: 2, limit: 20, total: 45, totalPages: 3 },
    });
    expect(db.query.mock.calls[1][1]).toEqual([TENANT, 20, 20]);
  });

  it('listMembers con búsqueda filtra por nombre o email y escapa los comodines LIKE', async () => {
    const { service, db } = setup();
    db.query
      .mockResolvedValueOnce({ rows: [{ total: 0 }] })
      .mockResolvedValueOnce({ rows: [] });

    const res = await service.listMembers(adminAuth(), {
      page: 1,
      limit: 20,
      search: 'a%b_c',
      area: [],
    });

    expect(res.meta).toEqual({ page: 1, limit: 20, total: 0, totalPages: 0 });
    expect(db.query.mock.calls[0][1]).toEqual([TENANT, '%a\\%b\\_c%']);
    expect(db.query.mock.calls[0][0]).toContain(
      'u.name ILIKE $2 OR u.email ILIKE $2',
    );
  });

  it('listMembers filtra por área con ANY y numera los parámetros', async () => {
    const { service, db } = setup();
    db.query
      .mockResolvedValueOnce({ rows: [{ total: 0 }] })
      .mockResolvedValueOnce({ rows: [] });

    await service.listMembers(adminAuth(), {
      page: 1,
      limit: 20,
      search: '',
      area: ['ventas', 'administrativa'],
    });

    expect(db.query.mock.calls[0][0]).toContain('m.area = ANY($2::text[])');
    expect(db.query.mock.calls[1][1]).toEqual([
      TENANT,
      ['ventas', 'administrativa'],
      20,
      0,
    ]);
  });

  it('listAssignable devuelve solo datos mínimos de activos de ventas/administrativa', async () => {
    const { service, db } = setup();
    db.query
      .mockResolvedValueOnce({ rows: [{ total: 2 }] })
      .mockResolvedValueOnce({
        rows: [
          {
            user_id: 'u1',
            user_name: 'Ana',
            email: 'ana@acme.com',
            telefono: '300',
            activo: true,
            role_id: ROLE_ID,
            role_name: 'member',
            area: 'ventas',
            created_at: '2026-12-10T09:22:31.5Z',
          },
          {
            user_id: 'u2',
            user_name: 'Beto',
            email: null,
            activo: false,
            role_id: ROLE_ID,
            role_name: 'member',
            area: 'administrativa',
            created_at: '2026-12-10T09:22:31.5Z',
          },
        ],
      });

    const res = await service.listAssignable(adminAuth());

    expect(res).toEqual({
      data: [{ userId: 'u1', name: 'Ana', area: 'ventas' }],
    });
    expect(db.query.mock.calls[0][1]).toEqual([
      TENANT,
      ['ventas', 'administrativa'],
    ]);
  });
});
