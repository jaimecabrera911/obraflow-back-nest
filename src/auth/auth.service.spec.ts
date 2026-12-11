import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '../config/config.js';
import { ApiError } from '../common/http/api-error.js';
import { createOpaqueToken, sha256Hex } from '../crypto/tokens.js';
import { hashPassword } from '../crypto/argon2.js';
import { JwtManager } from '../crypto/jwt.js';
import type { MailService } from '../mail/mail.service.js';
import { AuthContext } from '../security/auth-context.js';
import { AuthRepository } from './auth.repository.js';
import { AuthService, pickActiveTenant } from './auth.service.js';
import type { MembershipInfo, UserAuthRecord } from './auth.types.js';

// Port de internal/auth/service_test.go (los casos que no necesitan PostgreSQL) más reglas de HU-001..HU-007.

const SECRET = '12345678901234567890123456789012';
const PASSWORD = 'obraflow-2026-segura';
const ACTIVE_MEMBERSHIP: MembershipInfo = {
  tenantId: 't1',
  tenantName: 'ACME',
  tenantStatus: 'active',
  roleId: 'r1',
  roleName: 'owner',
};

let pwHash: string;
beforeAll(async () => {
  pwHash = await hashPassword(PASSWORD);
});

/** Repositorio mockeado con vi.fn(); los valores por defecto son "sin datos". */
function makeRepo(overrides: Record<string, unknown> = {}) {
  return {
    register: vi.fn(),
    verifyEmail: vi.fn(),
    replaceVerificationToken: vi.fn().mockResolvedValue(null),
    findUserById: vi.fn().mockResolvedValue(null),
    findByEmail: vi.fn().mockResolvedValue(null),
    membershipsOf: vi.fn().mockResolvedValue([]),
    permissionsOf: vi.fn().mockResolvedValue(['tenant.view']),
    recordFailedLogin: vi.fn().mockResolvedValue(undefined),
    recordSuccessfulLogin: vi.fn().mockResolvedValue(undefined),
    createRefreshToken: vi.fn().mockResolvedValue(undefined),
    rotateRefreshToken: vi.fn(),
    revokeFamilyByTokenHash: vi.fn().mockResolvedValue(undefined),
    switchTenant: vi.fn().mockResolvedValue(undefined),
    createPasswordResetToken: vi.fn().mockResolvedValue(null),
    resetPassword: vi.fn().mockResolvedValue(undefined),
    updateProfile: vi.fn(),
    changePassword: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}
type RepoMock = ReturnType<typeof makeRepo>;

function makeMail() {
  return {
    sendVerificationEmail: vi.fn().mockResolvedValue(undefined),
    sendPasswordResetEmail: vi.fn().mockResolvedValue(undefined),
  };
}

function setup(repo: RepoMock, mail = makeMail()) {
  const jwt = new JwtManager({
    jwtSecret: SECRET,
    jwtAccessTtl: 900,
  } as AppConfig);
  const config = { jwtAccessTtl: 900 } as AppConfig;
  const service = new AuthService(
    repo as unknown as AuthRepository,
    mail as unknown as MailService,
    jwt,
    config,
  );
  return { service, jwt, mail };
}

/** Comprueba que la promesa rechaza con ApiError de ese status y código. */
async function expectApiError(
  promise: Promise<unknown>,
  status: number,
  code: string,
) {
  const err = await promise.then(
    () => {
      throw new Error('se esperaba un rechazo');
    },
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(ApiError);
  expect((err as ApiError).getStatus()).toBe(status);
  expect((err as ApiError).code).toBe(code);
  return err as ApiError;
}

const verifiedUser = (
  overrides: Partial<UserAuthRecord> = {},
): UserAuthRecord => ({
  id: 'u1',
  email: 'ana@acme.com',
  name: 'Ana',
  passwordHash: pwHash,
  emailVerifiedAt: new Date(),
  failedLoginAttempts: 0,
  lockedUntil: null,
  lastTenantId: null,
  ...overrides,
});

describe('pickActiveTenant', () => {
  const list: MembershipInfo[] = [
    { ...ACTIVE_MEMBERSHIP, tenantId: 't1', tenantStatus: 'active' },
    { ...ACTIVE_MEMBERSHIP, tenantId: 't2', tenantStatus: 'suspended' },
  ];

  it('vuelve a la membresía activa más antigua si el último tenant está suspendido', () => {
    expect(pickActiveTenant('t2', list)?.tenantId).toBe('t1');
  });

  it('usa el último tenant si sigue activo', () => {
    expect(pickActiveTenant('t1', list)?.tenantId).toBe('t1');
  });

  it('usa la primera membresía si no hay último tenant', () => {
    expect(pickActiveTenant(null, list)?.tenantId).toBe('t1');
  });

  it('devuelve null sin membresías', () => {
    expect(pickActiveTenant('t1', [])).toBeNull();
  });
});

describe('AuthService.login', () => {
  it('cuenta bloqueada: 423 ACCOUNT_LOCKED con retryAfter en segundos', async () => {
    const repo = makeRepo({
      findByEmail: vi
        .fn()
        .mockResolvedValue(
          verifiedUser({ lockedUntil: new Date(Date.now() + 10 * 60_000) }),
        ),
    });
    const { service } = setup(repo);

    const err = await expectApiError(
      service.login('ana@acme.com', PASSWORD),
      423,
      'ACCOUNT_LOCKED',
    );
    const retryAfter = (err.details as { retryAfter: number }).retryAfter;
    expect(retryAfter).toBeGreaterThan(590);
    expect(retryAfter).toBeLessThanOrEqual(600);
  });

  it('email sin verificar: 403 EMAIL_NOT_VERIFIED aunque la contraseña sea correcta', async () => {
    const repo = makeRepo({
      findByEmail: vi
        .fn()
        .mockResolvedValue(verifiedUser({ emailVerifiedAt: null })),
    });
    const { service } = setup(repo);

    await expectApiError(
      service.login('ana@acme.com', PASSWORD),
      403,
      'EMAIL_NOT_VERIFIED',
    );
  });

  it('contraseña incorrecta: registra el fallo y responde 401 INVALID_CREDENTIALS', async () => {
    const repo = makeRepo({
      findByEmail: vi.fn().mockResolvedValue(verifiedUser()),
    });
    const { service } = setup(repo);

    await expectApiError(
      service.login('ana@acme.com', 'wrong-password-123'),
      401,
      'INVALID_CREDENTIALS',
    );
    expect(repo.recordFailedLogin).toHaveBeenCalledWith('u1');
  });

  it('email desconocido: 401 INVALID_CREDENTIALS sin registrar fallo', async () => {
    const repo = makeRepo({ findByEmail: vi.fn().mockResolvedValue(null) });
    const { service } = setup(repo);

    await expectApiError(
      service.login('nadie@acme.com', PASSWORD),
      401,
      'INVALID_CREDENTIALS',
    );
    expect(repo.recordFailedLogin).not.toHaveBeenCalled();
  });

  it('única membresía en tenant suspendido: 403 TENANT_SUSPENDED', async () => {
    const repo = makeRepo({
      findByEmail: vi.fn().mockResolvedValue(verifiedUser()),
      membershipsOf: vi
        .fn()
        .mockResolvedValue([
          { ...ACTIVE_MEMBERSHIP, tenantStatus: 'suspended' },
        ]),
    });
    const { service } = setup(repo);

    await expectApiError(
      service.login('ana@acme.com', PASSWORD),
      403,
      'TENANT_SUSPENDED',
    );
  });

  it('login correcto: devuelve sesión, guarda solo el hash del refresh y actualiza last_tenant', async () => {
    const repo = makeRepo({
      findByEmail: vi.fn().mockResolvedValue(verifiedUser()),
      membershipsOf: vi.fn().mockResolvedValue([ACTIVE_MEMBERSHIP]),
      permissionsOf: vi.fn().mockResolvedValue(['tenant.view']),
    });
    const { service, jwt } = setup(repo);

    const sess = await service.login('ana@acme.com', PASSWORD);

    expect(sess.accessToken).not.toBe('');
    expect(sess.refreshToken).not.toBe('');
    expect(sess.expiresIn).toBe(900);
    expect(sess.activeTenant).toEqual({
      id: 't1',
      name: 'ACME',
      role: 'owner',
      permissions: ['tenant.view'],
    });
    expect(sess.memberships).toEqual([
      { tenantId: 't1', tenantName: 'ACME', roleId: 'r1', roleName: 'owner' },
    ]);
    expect(jwt.verify(sess.accessToken).tenantId).toBe('t1');

    expect(repo.recordSuccessfulLogin).toHaveBeenCalledWith('u1', 't1');
    const stored = repo.createRefreshToken.mock.calls[0][0];
    expect(stored.tokenHash).toBe(sha256Hex(sess.refreshToken));
    expect(stored.tokenHash).not.toBe(sess.refreshToken);
    expect(jwt.verify(sess.accessToken).sessionId).toBe(stored.familyId);
  });
});

describe('AuthService.refresh', () => {
  it.each([
    ['invalid', 401, 'TOKEN_INVALID'],
    ['expired', 401, 'TOKEN_EXPIRED'],
    ['not_member', 403, 'NOT_A_MEMBER'],
    ['tenant_suspended', 403, 'TENANT_SUSPENDED'],
  ])('estado %s responde %i %s', async (status, httpStatus, code) => {
    const repo = makeRepo({
      rotateRefreshToken: vi.fn().mockResolvedValue({ status }),
    });
    const { service } = setup(repo);

    await expectApiError(service.refresh('tok'), httpStatus, code);
  });

  it('rotación válida: par nuevo en la misma familia y mismo tenant', async () => {
    const repo = makeRepo({
      rotateRefreshToken: vi.fn().mockResolvedValue({
        status: 'rotated',
        userId: 'u1',
        tenantId: 't1',
        familyId: 'fam-1',
      }),
      membershipsOf: vi.fn().mockResolvedValue([ACTIVE_MEMBERSHIP]),
    });
    const { service, jwt } = setup(repo);

    const sess = await service.refresh('old-token');

    expect(jwt.verify(sess.accessToken)).toEqual({
      userId: 'u1',
      tenantId: 't1',
      sessionId: 'fam-1',
    });
    expect(repo.rotateRefreshToken.mock.calls[0][0]).toBe(
      sha256Hex('old-token'),
    );
    expect(sess.refreshToken).not.toBe('old-token');
  });

  it('membresía eliminada durante la sesión: 403 NOT_A_MEMBER', async () => {
    const repo = makeRepo({
      rotateRefreshToken: vi.fn().mockResolvedValue({
        status: 'rotated',
        userId: 'u1',
        tenantId: 't1',
        familyId: 'fam-1',
      }),
      membershipsOf: vi.fn().mockResolvedValue([]),
    });
    const { service } = setup(repo);

    await expectApiError(service.refresh('tok'), 403, 'NOT_A_MEMBER');
  });
});

describe('AuthService.switchTenant', () => {
  const auth = new AuthContext('u1', 't1', 's1', 'r1', new Set());

  it('rechaza un tenant ajeno con 403 NOT_A_MEMBER y no toca la BD', async () => {
    const repo = makeRepo({
      membershipsOf: vi.fn().mockResolvedValue([
        {
          ...ACTIVE_MEMBERSHIP,
          tenantId: 't2',
          tenantName: 'Beta',
          roleId: 'r2',
          roleName: 'admin',
        },
      ]),
    });
    const { service } = setup(repo);

    await expectApiError(
      service.switchTenant(auth, 't-other'),
      403,
      'NOT_A_MEMBER',
    );
    expect(repo.switchTenant).not.toHaveBeenCalled();
  });

  it('tenant suspendido donde sí es miembro: 403 TENANT_SUSPENDED', async () => {
    const repo = makeRepo({
      membershipsOf: vi
        .fn()
        .mockResolvedValue([
          { ...ACTIVE_MEMBERSHIP, tenantId: 't2', tenantStatus: 'suspended' },
        ]),
    });
    const { service } = setup(repo);

    await expectApiError(
      service.switchTenant(auth, 't2'),
      403,
      'TENANT_SUSPENDED',
    );
  });

  it('cambia a un tenant válido: revoca la familia anterior y emite familia nueva', async () => {
    const repo = makeRepo({
      membershipsOf: vi.fn().mockResolvedValue([
        ACTIVE_MEMBERSHIP,
        {
          ...ACTIVE_MEMBERSHIP,
          tenantId: 't2',
          tenantName: 'Beta',
          roleId: 'r2',
          roleName: 'admin',
        },
      ]),
      permissionsOf: vi.fn().mockResolvedValue(['members.view']),
    });
    const { service, jwt } = setup(repo);

    const sess = await service.switchTenant(auth, 't2');

    expect(sess.activeTenant.id).toBe('t2');
    expect(sess.activeTenant.role).toBe('admin');
    expect(repo.permissionsOf).toHaveBeenLastCalledWith('r2');

    const [userId, oldFamily, newFamily, target, newHash] =
      repo.switchTenant.mock.calls[0];
    expect(userId).toBe('u1');
    expect(oldFamily).toBe('s1');
    expect(target).toBe('t2');
    expect(newHash).toBe(sha256Hex(sess.refreshToken));
    expect(newFamily).not.toBe('s1');
    expect(jwt.verify(sess.accessToken)).toEqual({
      userId: 'u1',
      tenantId: 't2',
      sessionId: newFamily,
    });
  });
});

describe('AuthService.logout', () => {
  it('revoca la familia del refresh recibido, guardando solo su hash', async () => {
    const repo = makeRepo();
    const { service } = setup(repo);

    await service.logout('refresh-en-claro');

    expect(repo.revokeFamilyByTokenHash).toHaveBeenCalledWith(
      sha256Hex('refresh-en-claro'),
    );
  });
});

describe('AuthService.register', () => {
  it('guarda hash de contraseña y de token, envía el correo con el token en claro', async () => {
    const repo = makeRepo({
      register: vi.fn().mockResolvedValue({ userId: 'u1', tenantId: 't1' }),
    });
    const { service, mail } = setup(repo);

    const res = await service.register('Ana', 'ana@acme.com', PASSWORD, 'ACME');

    expect(res).toEqual({ userId: 'u1', tenantId: 't1' });
    const record = repo.register.mock.calls[0][0];
    expect(record.passwordHash).toMatch(/^\$argon2id\$/);
    expect(record.passwordHash).not.toContain(PASSWORD);
    expect(record.tenantName).toBe('ACME');

    const [recipient, token] = mail.sendVerificationEmail.mock.calls[0];
    expect(recipient).toEqual({ name: 'Ana', email: 'ana@acme.com' });
    expect(sha256Hex(token)).toBe(record.tokenHash);

    const ttl = record.tokenExpiresAt.getTime() - Date.now();
    expect(ttl).toBeGreaterThan(23 * 60 * 60_000);
    expect(ttl).toBeLessThanOrEqual(24 * 60 * 60_000);
  });
});

describe('AuthService.resendVerification', () => {
  it('sin cuenta o ya verificada: responde el mensaje genérico y no envía correo', async () => {
    const repo = makeRepo({
      replaceVerificationToken: vi.fn().mockResolvedValue(null),
    });
    const { service, mail } = setup(repo);

    await expect(service.resendVerification('nadie@acme.com')).resolves.toEqual(
      {
        message:
          'Si la cuenta existe y no está verificada, enviamos un correo.',
      },
    );
    expect(mail.sendVerificationEmail).not.toHaveBeenCalled();
  });

  it('cuenta pendiente: envía el correo con el token nuevo', async () => {
    const repo = makeRepo({
      replaceVerificationToken: vi
        .fn()
        .mockResolvedValue({ name: 'Ana', email: 'ana@acme.com' }),
    });
    const { service, mail } = setup(repo);

    await service.resendVerification('ana@acme.com');

    const [recipient, token] = mail.sendVerificationEmail.mock.calls[0];
    expect(recipient).toEqual({ name: 'Ana', email: 'ana@acme.com' });
    expect(sha256Hex(token)).toBe(
      repo.replaceVerificationToken.mock.calls[0][0].tokenHash,
    );
  });
});

describe('AuthService.forgotPassword', () => {
  it('responde siempre el mensaje genérico y solo envía correo si hay destinatario', async () => {
    const repo = makeRepo({
      createPasswordResetToken: vi.fn().mockResolvedValue(null),
    });
    const { service, mail } = setup(repo);

    await expect(service.forgotPassword('nadie@acme.com')).resolves.toEqual({
      message: 'Si la cuenta existe, enviamos un correo con instrucciones.',
    });
    expect(mail.sendPasswordResetEmail).not.toHaveBeenCalled();

    repo.createPasswordResetToken.mockResolvedValue({
      name: 'Ana',
      email: 'ana@acme.com',
    });
    await service.forgotPassword('ana@acme.com');
    expect(mail.sendPasswordResetEmail).toHaveBeenCalledTimes(1);
  });
});

describe('AuthService.resetPassword', () => {
  it('pasa el hash del token y un comprobador de contraseña repetida al repositorio', async () => {
    const { token } = createOpaqueToken();
    const repo = makeRepo();
    const { service } = setup(repo);

    await expect(
      service.resetPassword(token, 'nueva-contraseña-larga'),
    ).resolves.toEqual({
      reset: true,
    });

    const [tokenHash, newHash, matches] = repo.resetPassword.mock.calls[0];
    expect(tokenHash).toBe(sha256Hex(token));
    expect(newHash).toMatch(/^\$argon2id\$/);
    await expect(matches(pwHash)).resolves.toBe(false);
  });
});

describe('AuthService.changePassword', () => {
  const auth = new AuthContext('u1', 't1', 's1', 'r1', new Set());

  it('rechaza una nueva contraseña igual a la actual sin tocar la BD', async () => {
    const repo = makeRepo();
    const { service } = setup(repo);

    await expectApiError(
      service.changePassword(auth, PASSWORD, PASSWORD),
      400,
      'VALIDATION_ERROR',
    );
    expect(repo.changePassword).not.toHaveBeenCalled();
  });

  it('pasa la sesión actual al repositorio y comprobadores para la actual y la nueva', async () => {
    const repo = makeRepo();
    const { service } = setup(repo);

    await service.changePassword(auth, PASSWORD, 'otra-contraseña-larga');

    const input = repo.changePassword.mock.calls[0][0];
    expect(input.userId).toBe('u1');
    expect(input.currentSessionId).toBe('s1');
    expect(input.newPasswordHash).toMatch(/^\$argon2id\$/);
    await expect(input.verifyCurrent(pwHash)).resolves.toBe(true);
    await expect(input.matchesCurrent(pwHash)).resolves.toBe(false);
  });
});

describe('AuthService.me', () => {
  const auth = new AuthContext('u1', 't1', 's1', 'r1', new Set());
  const profile = {
    id: 'u1',
    name: 'Ana',
    email: 'ana@acme.com',
    isPlatformAdmin: false,
  };

  it('usuario inexistente: 401 TOKEN_INVALID', async () => {
    const { service } = setup(makeRepo());
    await expectApiError(service.me(auth), 401, 'TOKEN_INVALID');
  });

  it('sin membresía en el tenant del token: 403 NOT_A_MEMBER', async () => {
    const repo = makeRepo({
      findUserById: vi.fn().mockResolvedValue(profile),
      membershipsOf: vi
        .fn()
        .mockResolvedValue([{ ...ACTIVE_MEMBERSHIP, tenantId: 't2' }]),
    });
    const { service } = setup(repo);
    await expectApiError(service.me(auth), 403, 'NOT_A_MEMBER');
  });

  it('tenant suspendido: 403 TENANT_SUSPENDED', async () => {
    const repo = makeRepo({
      findUserById: vi.fn().mockResolvedValue(profile),
      membershipsOf: vi
        .fn()
        .mockResolvedValue([
          { ...ACTIVE_MEMBERSHIP, tenantStatus: 'suspended' },
        ]),
    });
    const { service } = setup(repo);
    await expectApiError(service.me(auth), 403, 'TENANT_SUSPENDED');
  });

  it('devuelve usuario, tenant activo con permisos y membresías sin roleId', async () => {
    const repo = makeRepo({
      findUserById: vi.fn().mockResolvedValue(profile),
      membershipsOf: vi.fn().mockResolvedValue([ACTIVE_MEMBERSHIP]),
      permissionsOf: vi.fn().mockResolvedValue(['tenant.view']),
    });
    const { service } = setup(repo);

    await expect(service.me(auth)).resolves.toEqual({
      user: profile,
      activeTenant: {
        id: 't1',
        name: 'ACME',
        role: { id: 'r1', name: 'owner' },
        permissions: ['tenant.view'],
      },
      memberships: [{ tenantId: 't1', tenantName: 'ACME', roleName: 'owner' }],
    });
  });
});

describe('AuthService.updateProfile', () => {
  it('devuelve el usuario actualizado bajo la clave user', async () => {
    const user = {
      id: 'u1',
      name: 'Ana P. Gómez',
      email: 'ana@acme.com',
      isPlatformAdmin: false,
    };
    const repo = makeRepo({ updateProfile: vi.fn().mockResolvedValue(user) });
    const { service } = setup(repo);

    await expect(service.updateProfile('u1', 'Ana P. Gómez')).resolves.toEqual({
      user,
    });
  });
});
