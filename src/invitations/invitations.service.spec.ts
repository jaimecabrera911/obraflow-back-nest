import { describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '../config/config.js';
import { ApiError } from '../common/http/api-error.js';
import { JwtManager } from '../crypto/jwt.js';
import { sha256Hex } from '../crypto/tokens.js';
import { MailService } from '../mail/mail.service.js';
import { AuthContext } from '../security/auth-context.js';
import { InvitationsRepository } from './invitations.repository.js';
import { InvitationsService } from './invitations.service.js';
import type { AcceptRepoResult, RoleRef } from './invitations.types.js';

// Port de TestInvitationsService (internal/invitations/invitations_test.go) y casos de HU-008/HU-009.

const CONFIG = {
  jwtSecret: '12345678901234567890123456789012',
  jwtAccessTtl: 900,
  appUrl: 'http://localhost:3000',
} as AppConfig;

const AUTH = new AuthContext('u1', 't1', 's1', 'r1', new Set());

type RepoParts = {
  role?: RoleRef | null;
  isMember?: boolean;
  hasPending?: boolean;
  tenantName?: string | null;
  accept?: AcceptRepoResult;
  deleted?: boolean;
};

function fakeRepo(parts: RepoParts = {}) {
  return {
    findRoleInTenant: vi
      .fn()
      .mockResolvedValue(parts.role === undefined ? null : parts.role),
    findTenantName: vi
      .fn()
      .mockResolvedValue(
        parts.tenantName === undefined ? 'ACME' : parts.tenantName,
      ),
    isMemberOfTenantByEmail: vi.fn().mockResolvedValue(parts.isMember ?? false),
    hasActivePendingInvitation: vi
      .fn()
      .mockResolvedValue(parts.hasPending ?? false),
    createInvitation: vi.fn(
      async (
        _tenantId: string,
        email: string,
        roleId: string,
        _hash: string,
        _by: string,
        expiresAt: Date,
      ) => ({
        id: 'inv1',
        email,
        roleId,
        expiresAt: expiresAt.toISOString(),
      }),
    ),
    listPendingInvitations: vi.fn().mockResolvedValue([]),
    deleteInvitation: vi.fn().mockResolvedValue(parts.deleted ?? true),
    acceptInvitation: vi.fn().mockResolvedValue(parts.accept),
  };
}

function fakeMail() {
  return {
    sendInvitationEmail: vi.fn().mockResolvedValue(undefined),
  };
}

function build(parts: RepoParts = {}) {
  const repo = fakeRepo(parts);
  const mail = fakeMail();
  const service = new InvitationsService(
    repo as unknown as InvitationsRepository,
    mail as unknown as MailService,
    new JwtManager(CONFIG),
    CONFIG,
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

const ADMIN_ROLE: RoleRef = { id: 'r1', name: 'admin' };
const EMAIL = 'a@b.com';

describe('InvitationsService.createInvitation', () => {
  it('rechaza el rol owner con 400 VALIDATION_ERROR', async () => {
    const { service } = build({ role: { id: 'r0', name: 'owner' } });
    const err = await apiErrorOf(service.createInvitation(AUTH, EMAIL, 'r0'));
    expect(err.getStatus()).toBe(400);
    expect(err.code).toBe('VALIDATION_ERROR');
  });

  it('rechaza un email que ya es miembro con 409 ALREADY_MEMBER', async () => {
    const { service } = build({ role: ADMIN_ROLE, isMember: true });
    const err = await apiErrorOf(service.createInvitation(AUTH, EMAIL, 'r1'));
    expect(err.getStatus()).toBe(409);
    expect(err.code).toBe('ALREADY_MEMBER');
  });

  it('rechaza una invitación pendiente duplicada con 409 INVITATION_PENDING', async () => {
    const { service, repo } = build({ role: ADMIN_ROLE, hasPending: true });
    const err = await apiErrorOf(service.createInvitation(AUTH, EMAIL, 'r1'));
    expect(err.getStatus()).toBe(409);
    expect(err.code).toBe('INVITATION_PENDING');
    expect(repo.createInvitation).not.toHaveBeenCalled();
  });

  it('devuelve 404 NOT_FOUND si el rol no existe en el tenant (incluye rol de otro tenant)', async () => {
    const { service } = build({ role: null });
    const err = await apiErrorOf(service.createInvitation(AUTH, EMAIL, 'r9'));
    expect(err.getStatus()).toBe(404);
    expect(err.code).toBe('NOT_FOUND');
  });

  it('caduca a los 7 días, guarda solo el hash del token y envía el token en el correo', async () => {
    const { service, repo, mail } = build({ role: ADMIN_ROLE });
    const before = Date.now();
    const res = await service.createInvitation(AUTH, EMAIL, 'r1');

    const sevenDays = 7 * 24 * 60 * 60_000;
    const expiresMs = new Date(res.expiresAt).getTime();
    expect(expiresMs - before).toBeGreaterThanOrEqual(sevenDays - 1000);
    expect(expiresMs - before).toBeLessThanOrEqual(sevenDays + 5000);

    const tokenHashArg = repo.createInvitation.mock.calls[0]?.[3];
    const sent = mail.sendInvitationEmail.mock.calls[0]?.[0];
    expect(sent?.token).toBeTruthy();
    expect(tokenHashArg).toBe(sha256Hex(sent?.token ?? ''));
    expect(tokenHashArg).not.toBe(sent?.token);
    expect(sent).toMatchObject({
      email: EMAIL,
      tenantName: 'ACME',
      roleName: 'admin',
    });
    expect(res).toMatchObject({ id: 'inv1', email: EMAIL, roleId: 'r1' });
  });

  it('usa "la empresa" en el correo si no puede leer el nombre del tenant', async () => {
    const repo = fakeRepo({ role: ADMIN_ROLE });
    repo.findTenantName.mockRejectedValue(new Error('db caída'));
    const mail = fakeMail();
    const service = new InvitationsService(
      repo as unknown as InvitationsRepository,
      mail as unknown as MailService,
      new JwtManager(CONFIG),
      CONFIG,
    );

    const res = await service.createInvitation(AUTH, EMAIL, 'r1');
    expect(res.id).toBe('inv1');
    expect(mail.sendInvitationEmail.mock.calls[0]?.[0]).toMatchObject({
      tenantName: 'la empresa',
    });
  });
});

describe('InvitationsService.cancelInvitation', () => {
  it('devuelve 404 NOT_FOUND si la invitación no es del tenant', async () => {
    const { service } = build({ deleted: false });
    const err = await apiErrorOf(service.cancelInvitation('t1', 'inv9'));
    expect(err.getStatus()).toBe(404);
    expect(err.code).toBe('NOT_FOUND');
  });
});

describe('InvitationsService.acceptInvitation', () => {
  it('cuenta nueva: devuelve la sesión (201) con el token de acceso', async () => {
    const { service, repo } = build({
      accept: {
        branch: 'created',
        userId: 'u2',
        tenantId: 't1',
        tenantName: 'ACME',
        roleId: 'r1',
        roleName: 'admin',
        permissions: ['tenant.view'],
        familyId: 'f1',
        refreshToken: 'rt1',
      },
    });

    const res = await service.acceptInvitation('tok', null, null);
    expect(res.status).toBe('created');
    if (res.status !== 'created') return;
    expect(res.session.accessToken).not.toBe('');
    expect(res.session.refreshToken).toBe('rt1');
    expect(res.session.expiresIn).toBe(900);
    expect(res.session.activeTenant).toEqual({
      id: 't1',
      name: 'ACME',
      role: 'admin',
      permissions: ['tenant.view'],
    });
    expect(res.session.memberships).toEqual([
      { tenantId: 't1', tenantName: 'ACME', roleId: 'r1', roleName: 'admin' },
    ]);
    // El repositorio recibe el hash del token, nunca el token en claro.
    expect(repo.acceptInvitation.mock.calls[0]?.[0]).toBe(sha256Hex('tok'));
  });

  it('cuenta existente: devuelve el tenant (200) sin sesión', async () => {
    const { service } = build({
      accept: { branch: 'existing', tenantId: 't1', tenantName: 'ACME' },
    });

    const res = await service.acceptInvitation('tok', undefined, undefined);
    expect(res).toEqual({
      status: 'existing',
      tenant: { tenantId: 't1', tenantName: 'ACME' },
    });
  });
});
