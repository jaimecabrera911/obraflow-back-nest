import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '../config/config.js';
import { ApiError } from '../common/http/api-error.js';
import { JwtManager } from '../crypto/jwt.js';
import { SecurityGuard } from './security.guard.js';
import { SecurityRepository } from './security.repository.js';
import type { PermissionKey } from '../auth/permissions.js';
import {
  SECURITY_REQUIREMENT_KEY,
  IS_PUBLIC_KEY,
  SecurityRequirement,
} from './decorators.js';

const SECRET = '12345678901234567890123456789012';

function setup(opts: {
  requirement?: SecurityRequirement;
  isPublic?: boolean;
  nodeEnv?: AppConfig['nodeEnv'];
  header?: string;
  snapshot?: unknown;
  isAdmin?: boolean;
}) {
  const jwt = new JwtManager({
    jwtSecret: SECRET,
    jwtAccessTtl: 900,
  } as AppConfig);
  const token = jwt.sign('u-1', 't-1', 's-1');
  const reflector = {
    getAllAndOverride: vi.fn((key: string) => {
      if (key === IS_PUBLIC_KEY) return opts.isPublic ? true : undefined;
      if (key === SECURITY_REQUIREMENT_KEY) return opts.requirement;
      return undefined;
    }),
  } as unknown as Reflector;
  const repository = {
    loadMembership: vi.fn().mockResolvedValue(opts.snapshot ?? null),
    isPlatformAdmin: vi.fn().mockResolvedValue(opts.isAdmin ?? false),
  };
  const request: Record<string, unknown> = {
    headers: { authorization: opts.header ?? `Bearer ${token}` },
  };
  const context = {
    getHandler: () => undefined,
    getClass: () => undefined,
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
  const guard = new SecurityGuard(
    reflector,
    jwt,
    repository as unknown as SecurityRepository,
    { nodeEnv: opts.nodeEnv ?? 'test' } as AppConfig,
  );
  return { guard, context, request, repository };
}

const active = {
  roleId: 'r-1',
  tenantStatus: 'active',
  emailVerifiedAt: '2026-01-01 00:00:00+00',
  permissions: ['tenant.view'],
};
const all = (...permissions: PermissionKey[]): SecurityRequirement => ({
  mode: 'all',
  permissions,
});
const any = (...permissions: PermissionKey[]): SecurityRequirement => ({
  mode: 'any',
  permissions,
});

async function errorOf(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (e) {
    return e as ApiError;
  }
  throw new Error('se esperaba un error');
}

describe('SecurityGuard', () => {
  it('sin cabecera Authorization -> 401 TOKEN_INVALID "Falta el access token"', async () => {
    const { guard, context } = setup({ requirement: all(), header: '' });
    const error = await errorOf(guard.canActivate(context));
    expect(error.getStatus()).toBe(401);
    expect(error.code).toBe('TOKEN_INVALID');
    expect(error.message).toBe('Falta el access token');
  });

  it('esquema distinto de Bearer o token vacío -> TOKEN_INVALID "Falta el access token"', async () => {
    for (const header of ['Basic abc', 'Bearer    ', 'Bearer']) {
      const { guard, context } = setup({ requirement: all(), header });
      const error = await errorOf(guard.canActivate(context));
      expect(error.code).toBe('TOKEN_INVALID');
      expect(error.message).toBe('Falta el access token');
    }
  });

  it('token caducado -> 401 TOKEN_EXPIRED', async () => {
    const jwtExpired = new JwtManager({
      jwtSecret: SECRET,
      jwtAccessTtl: -10,
    } as AppConfig);
    const token = jwtExpired.sign('u-1', 't-1', 's-1');
    const { guard, context } = setup({
      requirement: all(),
      header: `Bearer ${token}`,
    });
    const error = await errorOf(guard.canActivate(context));
    expect(error.code).toBe('TOKEN_EXPIRED');
    expect(error.message).toBe('El access token ha caducado');
  });

  it('token inválido -> 401 TOKEN_INVALID con su mensaje', async () => {
    const { guard, context } = setup({
      requirement: all(),
      header: 'Bearer no.es.jwt',
    });
    const error = await errorOf(guard.canActivate(context));
    expect(error.getStatus()).toBe(401);
    expect(error.message).toBe('El access token no es válido o caducó');
  });

  it('usuario sin membresía -> 403 NOT_A_MEMBER', async () => {
    const { guard, context } = setup({ requirement: all(), snapshot: null });
    expect((await errorOf(guard.canActivate(context))).code).toBe(
      'NOT_A_MEMBER',
    );
  });

  it('email sin verificar -> 403 EMAIL_NOT_VERIFIED', async () => {
    const { guard, context } = setup({
      requirement: all(),
      snapshot: { ...active, emailVerifiedAt: null },
    });
    expect((await errorOf(guard.canActivate(context))).code).toBe(
      'EMAIL_NOT_VERIFIED',
    );
  });

  it('tenant suspendido -> 403 TENANT_SUSPENDED', async () => {
    const { guard, context } = setup({
      requirement: all(),
      snapshot: { ...active, tenantStatus: 'suspended' },
    });
    const error = await errorOf(guard.canActivate(context));
    expect(error.code).toBe('TENANT_SUSPENDED');
    expect(error.message).toBe('El tenant está suspendido');
  });

  it('permiso que falta -> 403 FORBIDDEN con details.required fuera de producción', async () => {
    const { guard, context } = setup({
      requirement: all('roles.manage'),
      snapshot: active,
    });
    const error = await errorOf(guard.canActivate(context));
    expect(error.getStatus()).toBe(403);
    expect(error.message).toBe('No tienes los permisos necesarios');
    expect(error.details).toEqual({ required: ['roles.manage'] });
  });

  it('en producción no expone details', async () => {
    const { guard, context } = setup({
      requirement: all('roles.manage'),
      snapshot: active,
      nodeEnv: 'production',
    });
    expect((await errorOf(guard.canActivate(context))).details).toBeUndefined();
  });

  it('RequirePermissions exige todos los permisos', async () => {
    const { guard, context } = setup({
      requirement: all('tenant.view', 'roles.manage'),
      snapshot: active,
    });
    expect((await errorOf(guard.canActivate(context))).code).toBe('FORBIDDEN');
  });

  it('RequireAnyPermissions basta con uno', async () => {
    const { guard, context, request } = setup({
      requirement: any('roles.view', 'tenant.view'),
      snapshot: active,
    });
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(
      (request.auth as { hasPermission(k: string): boolean }).hasPermission(
        'tenant.view',
      ),
    ).toBe(true);
  });

  it('RequireAnyPermissions sin ninguno -> FORBIDDEN', async () => {
    const { guard, context } = setup({
      requirement: any('roles.view', 'roles.manage'),
      snapshot: active,
    });
    expect((await errorOf(guard.canActivate(context))).code).toBe('FORBIDDEN');
  });

  it('solo autenticación (sin permisos) y sin decorador: permite con token válido', async () => {
    const { guard, context, request } = setup({
      requirement: all(),
      snapshot: active,
    });
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.auth).toMatchObject({
      userId: 'u-1',
      tenantId: 't-1',
      sessionId: 's-1',
      roleId: 'r-1',
    });
  });

  it('sin decorador (fail-closed) exige autenticación', async () => {
    const { guard, context } = setup({ requirement: undefined, header: '' });
    expect((await errorOf(guard.canActivate(context))).code).toBe(
      'TOKEN_INVALID',
    );
  });

  it('@Public() no exige autenticación', async () => {
    const { guard, context, repository } = setup({
      isPublic: true,
      header: '',
    });
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(repository.loadMembership).not.toHaveBeenCalled();
  });

  it('RequirePlatformAdmin comprueba is_platform_admin', async () => {
    const denied = setup({
      requirement: { mode: 'platformAdmin', permissions: [] },
      snapshot: active,
      isAdmin: false,
    });
    const error = await errorOf(denied.guard.canActivate(denied.context));
    expect(error.code).toBe('FORBIDDEN');
    expect(error.message).toBe(
      'Acceso exclusivo para administradores de plataforma',
    );

    const allowed = setup({
      requirement: { mode: 'platformAdmin', permissions: [] },
      snapshot: active,
      isAdmin: true,
    });
    await expect(allowed.guard.canActivate(allowed.context)).resolves.toBe(
      true,
    );
  });
});
