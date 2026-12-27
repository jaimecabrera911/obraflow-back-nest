import { describe, expect, it, vi } from 'vitest';
import { InvitationsRepository } from '../invitations/invitations.repository.js';
import { InvitationsService } from '../invitations/invitations.service.js';
import { MembersService } from '../members/members.service.js';
import { SecurityRepository } from '../security/security.repository.js';
import { RolePatchSchema } from './roles.schemas.js';
import { RolesService } from './roles.service.js';

const auth = { tenantId: 't1', userId: 'u1', roleId: 'r-mine', hasPermission: () => true } as never;
const inactive = { id: 'r1', name: 'Supervisor', active: false };

function roles(role: { id: string; isSystem: boolean }) {
  const repo = { findRoleById: vi.fn().mockResolvedValue(role), setRoleActive: vi.fn().mockResolvedValue({}) };
  return { service: new RolesService(repo as never), repo };
}

describe('Roles desactivados', () => {
  it.each([
    [{ id: 'r1', isSystem: true }, 'r-mine', 403, 'FORBIDDEN'],
    [{ id: 'r-mine', isSystem: false }, 'r-mine', 409, 'SELF_ROLE_DEACTIVATE'],
  ])('no desactiva %o', async (role, mine, status, code) => {
    const { service, repo } = roles(role);
    await expect(service.setRoleActive('t1', mine, role.id, false)).rejects.toMatchObject({ status, code });
    expect(repo.setRoleActive).not.toHaveBeenCalled();
  });

  it('desactiva y reactiva un rol propio de la empresa', async () => {
    const { service, repo } = roles({ id: 'r1', isSystem: false });
    await service.setRoleActive('t1', 'r-mine', 'r1', false);
    await service.setRoleActive('t1', 'r-mine', 'r1', true);
    expect(repo.setRoleActive.mock.calls).toEqual([
      ['r1', 't1', false],
      ['r1', 't1', true],
    ]);
  });

  it('PATCH distingue activar/desactivar de la edición completa', () => {
    expect(RolePatchSchema.parse({ active: false })).toEqual({ toggle: true, active: false });
    expect(RolePatchSchema.parse({ name: 'Obra', permissions: ['tenant.view'], active: true })).toMatchObject({
      toggle: false,
      active: true,
    });
    expect(RolePatchSchema.safeParse({ active: 'no' }).success).toBe(false);
    expect(RolePatchSchema.safeParse({}).success).toBe(false);
  });

  it('las guardas solo leen permisos de un rol activo', async () => {
    const query = vi.fn().mockResolvedValue({ rows: [{ role_id: 'r1', status: 'active', permission_key: null }] });
    const snapshot = await new SecurityRepository({ query } as never).loadMembership('u1', 't1');
    expect(query.mock.calls[0][0]).toContain('ro.active');
    expect(snapshot?.permissions).toEqual([]);
  });

  it('no se asigna, invita ni crea usuario con un rol desactivado', async () => {
    const repo = { findRole: vi.fn().mockResolvedValue(inactive), findMember: vi.fn().mockResolvedValue({ roleName: 'member' }) };
    const members = new MembersService(repo as never, undefined as never);
    await expect(members.updateRole(auth, 'u2', 'r1')).rejects.toMatchObject({ status: 409, code: 'ROLE_INACTIVE' });
    await expect(members.createMember(auth, { roleId: 'r1' } as never)).rejects.toMatchObject({ code: 'ROLE_INACTIVE' });

    const invitations = new InvitationsService(
      { findRoleInTenant: vi.fn().mockResolvedValue(inactive) } as never,
      {} as never,
      {} as never,
      {} as never,
    );
    await expect(invitations.createInvitation(auth, 'a@b.co', 'r1')).rejects.toMatchObject({ code: 'ROLE_INACTIVE' });
  });

  it('una invitación pendiente de un rol desactivado no se acepta ni se consume', async () => {
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('FROM invitations'))
        return { rows: [{ id: 'i1', tenant_id: 't1', role_id: 'r1', expires_at: '2099-01-01T00:00:00Z', accepted_at: null }] };
      if (sql.includes('FROM tenants')) return { rows: [{ name: 'ACME', status: 'active', suspended_at: null }] };
      if (sql.includes('FROM roles')) return { rows: [{ name: 'Supervisor', active: false }] };
      return { rows: [] };
    });
    const db = { transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn({ query })) };
    await expect(new InvitationsRepository(db as never).acceptInvitation('hash', 'Ana', 'x')).rejects.toMatchObject({
      status: 409,
      code: 'ROLE_INACTIVE',
    });
    expect(query.mock.calls.some(([sql]) => sql.includes('accepted_at = $1'))).toBe(false);
  });
});
