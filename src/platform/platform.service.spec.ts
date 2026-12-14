import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../common/http/api-error.js';
import { sha256Hex } from '../crypto/tokens.js';
import { MailService } from '../mail/mail.service.js';
import { AuthContext } from '../security/auth-context.js';
import { PlatformRepository } from './platform.repository.js';
import { PlatformService } from './platform.service.js';
import type { PlatformTenantDetail } from './platform.types.js';

// Port de TestPlatformService (internal/platform/platform_test.go) y casos de HU-012.

const AUTH = new AuthContext('u-admin', 't-admin', 's1', 'r1', new Set());

function fakeRepo(parts: {
  tenant?: PlatformTenantDetail | null;
  isMember?: boolean;
  memberCount?: number;
  unlockOk?: boolean;
  resendResult?: { id: string; email: string; expiresAt: string; tenantName: string } | null;
}) {
  return {
    findTenantById: vi.fn().mockResolvedValue(parts.tenant ?? null),
    findTenantOverview: vi.fn().mockResolvedValue(
      parts.tenant
        ? {
            tenant: parts.tenant,
            members: [],
            pendingInvitations: [],
            usage: { projectsCount: 0, dealsCount: 0, budgetsCount: 0 },
          }
        : null,
    ),
    isMemberOfTenant: vi.fn().mockResolvedValue(parts.isMember ?? false),
    countMembersOfTenant: vi.fn().mockResolvedValue(parts.memberCount ?? 0),
    deleteTenantById: vi.fn().mockResolvedValue(undefined),
    resendOwnerInvitation: vi
      .fn()
      .mockResolvedValue(parts.resendResult ?? null),
    unlockUser: vi.fn().mockResolvedValue(parts.unlockOk ?? true),
    suspendTenant: vi.fn(async (id: string) => ({
      id,
      name: 'Beta',
      status: 'suspended',
      suspendedAt: '2026-12-10T09:00:00Z',
      createdAt: '2026-12-01T09:00:00Z',
      updatedAt: '2026-12-10T09:00:00Z',
    })),
    reactivateTenant: vi.fn(async (id: string) => ({
      id,
      name: 'Beta',
      status: 'active',
      suspendedAt: null,
      createdAt: '2026-12-01T09:00:00Z',
      updatedAt: '2026-12-10T09:00:00Z',
    })),
    createTenantWithSystemRolesAndInvitation: vi.fn(
      async (
        name: string,
        ownerEmail: string,
        _by: string,
        _hash: string,
        expiresAt: Date,
      ) => ({
        tenant: { id: 't9', name, status: 'active' },
        invitation: {
          id: 'i9',
          email: ownerEmail,
          expiresAt: expiresAt.toISOString(),
        },
      }),
    ),
  };
}

function build(parts: Parameters<typeof fakeRepo>[0] = {}) {
  const repo = fakeRepo(parts);
  const mail = { sendInvitationEmail: vi.fn().mockResolvedValue(undefined) };
  const service = new PlatformService(
    repo as unknown as PlatformRepository,
    mail as unknown as MailService,
  );
  return { repo, mail, service };
}

async function apiErrorOf(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (err) {
    if (err instanceof ApiError) return err;
    throw err;
  }
  throw new Error('se esperaba un ApiError');
}

const ACTIVE_TENANT: PlatformTenantDetail = {
  id: 't1',
  name: 'ACME',
  status: 'active',
  suspendedAt: null,
  createdAt: '2026-12-01T09:00:00Z',
  updatedAt: '2026-12-01T09:00:00Z',
};

describe('PlatformService.suspendTenant', () => {
  it('rechaza suspender un tenant del que el superadmin es miembro (409 SELF_TENANT_SUSPEND)', async () => {
    const { service, repo } = build({
      tenant: ACTIVE_TENANT,
      isMember: true,
    });
    const err = await apiErrorOf(service.suspendTenant(AUTH, 't1'));
    expect(err.getStatus()).toBe(409);
    expect(err.code).toBe('SELF_TENANT_SUSPEND');
    expect(repo.suspendTenant).not.toHaveBeenCalled();
  });

  it('es idempotente: un tenant ya suspendido responde 200 sin volver a escribir', async () => {
    const suspended: PlatformTenantDetail = {
      ...ACTIVE_TENANT,
      id: 't2',
      status: 'suspended',
    };
    const { service, repo } = build({ tenant: suspended });
    const res = await service.suspendTenant(AUTH, 't2');
    expect(res.status).toBe('suspended');
    expect(repo.suspendTenant).not.toHaveBeenCalled();
  });

  it('suspende un tenant activo del que no es miembro', async () => {
    const { service, repo } = build({ tenant: ACTIVE_TENANT });
    const res = await service.suspendTenant(AUTH, 't1');
    expect(res.status).toBe('suspended');
    expect(repo.suspendTenant).toHaveBeenCalledWith('t1');
  });

  it('devuelve 404 NOT_FOUND si el tenant no existe', async () => {
    const { service } = build({ tenant: null });
    const err = await apiErrorOf(service.suspendTenant(AUTH, 'nope'));
    expect(err.getStatus()).toBe(404);
    expect(err.code).toBe('NOT_FOUND');
  });
});

describe('PlatformService.reactivateTenant', () => {
  it('es idempotente: un tenant activo responde 200 sin escribir', async () => {
    const { service, repo } = build({ tenant: ACTIVE_TENANT });
    const res = await service.reactivateTenant('t1');
    expect(res.status).toBe('active');
    expect(repo.reactivateTenant).not.toHaveBeenCalled();
  });
});

describe('PlatformService.createTenant', () => {
  it('crea el tenant e invita al owner con token de 7 días guardado como hash', async () => {
    const { service, repo, mail } = build();
    const before = Date.now();
    const res = await service.createTenant(AUTH, 'Beta', 'owner@beta.com');

    expect(res.tenant).toEqual({ id: 't9', name: 'Beta', status: 'active' });
    const expiresMs = new Date(res.invitation.expiresAt).getTime();
    expect(expiresMs - before).toBeGreaterThan(6.9 * 24 * 60 * 60_000);
    expect(expiresMs - before).toBeLessThan(7.1 * 24 * 60 * 60_000);

    const tokenHashArg =
      repo.createTenantWithSystemRolesAndInvitation.mock.calls[0]?.[3];
    const sent = mail.sendInvitationEmail.mock.calls[0]?.[0];
    expect(tokenHashArg).toBe(sha256Hex(sent?.token ?? ''));
    expect(sent).toMatchObject({
      email: 'owner@beta.com',
      tenantName: 'Beta',
      roleName: 'owner',
    });
  });
});

describe('PlatformService.deleteTenant', () => {
  it('rechaza eliminar un tenant con miembros activos (409 TENANT_NOT_EMPTY)', async () => {
    const { service, repo } = build({ tenant: ACTIVE_TENANT, memberCount: 2 });
    const err = await apiErrorOf(service.deleteTenant(AUTH, 't1'));
    expect(err.getStatus()).toBe(409);
    expect(err.code).toBe('TENANT_NOT_EMPTY');
    expect(repo.deleteTenantById).not.toHaveBeenCalled();
  });

  it('elimina un tenant vacío del que no es miembro', async () => {
    const { service, repo } = build({ tenant: ACTIVE_TENANT, memberCount: 0 });
    await service.deleteTenant(AUTH, 't1');
    expect(repo.deleteTenantById).toHaveBeenCalledWith('t1');
  });
});

describe('PlatformService.resendOwnerInvitation & unlockUser', () => {
  it('reenvía la invitación pendiente de owner y rota el hash', async () => {
    const { service, repo, mail } = build({
      tenant: ACTIVE_TENANT,
      resendResult: {
        id: 'inv-1',
        email: 'owner@acme.com',
        expiresAt: '2026-12-20T00:00:00Z',
        tenantName: 'ACME',
      },
    });
    const res = await service.resendOwnerInvitation('t1');
    expect(res.email).toBe('owner@acme.com');
    const hashArg = repo.resendOwnerInvitation.mock.calls[0]?.[1];
    const sent = mail.sendInvitationEmail.mock.calls[0]?.[0];
    expect(hashArg).toBe(sha256Hex(sent?.token ?? ''));
  });

  it('devuelve 404 al desbloquear un usuario inexistente', async () => {
    const { service } = build({ unlockOk: false });
    const err = await apiErrorOf(service.unlockUser('u-missing'));
    expect(err.getStatus()).toBe(404);
  });
});
