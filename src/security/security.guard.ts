import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { APP_CONFIG } from '../config/config.js';
import type { AppConfig } from '../config/config.js';
import { ApiError } from '../common/http/api-error.js';
import type { AppRequest } from '../common/http/request-meta.js';
import { AccessClaims, JwtManager, TokenExpiredError } from '../crypto/jwt.js';
import { AuthContext } from './auth-context.js';
import {
  IS_PUBLIC_KEY,
  SECURITY_REQUIREMENT_KEY,
  SecurityRequirement,
} from './decorators.js';
import { SecurityRepository } from './security.repository.js';

const AUTHENTICATED_ONLY: SecurityRequirement = {
  mode: 'all',
  permissions: [],
};

/**
 * Guard global (APP_GUARD), fail-closed. Equivalente a middleware.Security:
 * - @Public(): sin autenticación.
 * - Sin decorador: exige autenticación (solo token válido + membresía activa).
 * - @RequirePermissions / @RequireAnyPermissions / @RequirePlatformAdmin según el decorador.
 * Se ejecuta después del rate limit global y antes de los pipes de validación.
 */
@Injectable()
export class SecurityGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtManager,
    private readonly repository: SecurityRepository,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets))
      return true;

    const requirement =
      this.reflector.getAllAndOverride<SecurityRequirement | undefined>(
        SECURITY_REQUIREMENT_KEY,
        targets,
      ) ?? AUTHENTICATED_ONLY;
    const request = context.switchToHttp().getRequest<AppRequest>();
    const auth = await this.authenticate(request);

    if (requirement.mode === 'platformAdmin') {
      if (!(await this.repository.isPlatformAdmin(auth.userId))) {
        throw new ApiError(
          403,
          'FORBIDDEN',
          'Acceso exclusivo para administradores de plataforma',
        );
      }
    } else if (requirement.mode === 'all') {
      if (requirement.permissions.some((p) => !auth.hasPermission(p)))
        throw this.forbidden(requirement.permissions);
    } else if (
      requirement.permissions.length > 0 &&
      !requirement.permissions.some((p) => auth.hasPermission(p))
    ) {
      throw this.forbidden(requirement.permissions);
    }

    request.auth = auth;
    return true;
  }

  private async authenticate(request: AppRequest): Promise<AuthContext> {
    // Equivalente a strings.SplitN(header, " ", 2) con esquema "Bearer" exacto.
    const header = request.headers.authorization ?? '';
    const space = header.indexOf(' ');
    const scheme = space < 0 ? '' : header.slice(0, space);
    const token = space < 0 ? '' : header.slice(space + 1).trim();
    if (scheme !== 'Bearer' || token === '') {
      throw new ApiError(401, 'TOKEN_INVALID', 'Falta el access token');
    }

    let claims: AccessClaims;
    try {
      claims = this.jwt.verify(token);
    } catch (err) {
      if (err instanceof TokenExpiredError)
        throw new ApiError(401, 'TOKEN_EXPIRED', 'El access token ha caducado');
      throw new ApiError(
        401,
        'TOKEN_INVALID',
        'El access token no es válido o caducó',
      );
    }

    const snapshot = await this.repository.loadMembership(
      claims.userId,
      claims.tenantId,
    );
    if (!snapshot)
      throw new ApiError(403, 'NOT_A_MEMBER', 'No perteneces a este tenant');
    if (snapshot.emailVerifiedAt === null) {
      throw new ApiError(
        403,
        'EMAIL_NOT_VERIFIED',
        'Verifica tu email antes de entrar',
      );
    }
    if (snapshot.tenantStatus !== 'active')
      throw new ApiError(403, 'TENANT_SUSPENDED', 'El tenant está suspendido');

    return new AuthContext(
      claims.userId,
      claims.tenantId,
      claims.sessionId,
      snapshot.roleId,
      new Set(snapshot.permissions),
    );
  }

  /** Details `{ required }` solo fuera de producción y si hay permisos requeridos. */
  private forbidden(required: readonly string[]): ApiError {
    if (this.config.nodeEnv !== 'production' && required.length > 0) {
      return new ApiError(
        403,
        'FORBIDDEN',
        'No tienes los permisos necesarios',
        { required: [...required] },
      );
    }
    return new ApiError(403, 'FORBIDDEN', 'No tienes los permisos necesarios');
  }
}
