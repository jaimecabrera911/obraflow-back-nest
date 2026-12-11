import {
  createParamDecorator,
  ExecutionContext,
  SetMetadata,
} from '@nestjs/common';
import type { PermissionKey } from '../auth/permissions.js';
import { AuthContext } from './auth-context.js';
import type { AppRequest } from '../common/http/request-meta.js';

export const IS_PUBLIC_KEY = 'security:public';
export const SECURITY_REQUIREMENT_KEY = 'security:requirement';

export type SecurityRequirement =
  | { mode: 'all'; permissions: readonly PermissionKey[] }
  | { mode: 'any'; permissions: readonly PermissionKey[] }
  | { mode: 'platformAdmin'; permissions: readonly never[] };

/** Ruta sin autenticación (equivalente a no montar middleware de seguridad en Go). */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

/**
 * Exige autenticación y TODOS los permisos indicados. Sin argumentos: solo autenticación.
 * Equivalente a sec.RequirePermissions(...).
 */
export const RequirePermissions = (...permissions: PermissionKey[]) =>
  SetMetadata<string, SecurityRequirement>(SECURITY_REQUIREMENT_KEY, {
    mode: 'all',
    permissions,
  });

/** Exige autenticación y AL MENOS UNO de los permisos. Equivalente a sec.RequireAnyPermissions(...). */
export const RequireAnyPermissions = (...permissions: PermissionKey[]) =>
  SetMetadata<string, SecurityRequirement>(SECURITY_REQUIREMENT_KEY, {
    mode: 'any',
    permissions,
  });

/** Exige un usuario con users.is_platform_admin = true. Equivalente a sec.RequirePlatformAdmin(). */
export const RequirePlatformAdmin = () =>
  SetMetadata<string, SecurityRequirement>(SECURITY_REQUIREMENT_KEY, {
    mode: 'platformAdmin',
    permissions: [],
  });

/** Inyecta el AuthContext de la petición. Solo válido en rutas protegidas. */
export const CurrentAuth = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthContext => {
    return ctx.switchToHttp().getRequest<AppRequest>().auth as AuthContext;
  },
);
