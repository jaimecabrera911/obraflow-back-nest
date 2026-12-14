import { Inject, Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { APP_CONFIG, type AppConfig } from '../config/config.js';
import { ApiError } from '../common/http/api-error.js';
import { sha256Hex, createOpaqueToken } from '../crypto/tokens.js';
import { hashPassword } from '../crypto/argon2.js';
import { JwtManager } from '../crypto/jwt.js';
import { MailService } from '../mail/mail.service.js';
import type { AuthContext } from '../security/auth-context.js';
import { AuthRepository } from './auth.repository.js';
import type { UpdateExtendedProfileBody } from './auth.schemas.js';
import type {
  ExtendedProfileRecord,
  MembershipInfo,
  ProfileResponse,
  SessionResponse,
  UserProfileRecord,
} from './auth.types.js';
import { passwordMatches } from './passwords.js';

const VERIFICATION_TTL_MS = 24 * 60 * 60_000;
const REFRESH_TTL_MS = 30 * 24 * 60 * 60_000;
const PASSWORD_RESET_TTL_MS = 60 * 60_000;

export const RESEND_VERIFICATION_MESSAGE =
  'Si la cuenta existe y no está verificada, enviamos un correo.';
export const FORGOT_PASSWORD_MESSAGE =
  'Si la cuenta existe, enviamos un correo con instrucciones.';

/** Tenant activo: `lastTenantId` si sigue siendo membresía activa; si no, la membresía más antigua. */
export function pickActiveTenant(
  lastTenantId: string | null,
  memberships: MembershipInfo[],
): MembershipInfo | null {
  if (lastTenantId !== null) {
    const last = memberships.find(
      (m) => m.tenantId === lastTenantId && m.tenantStatus === 'active',
    );
    if (last) return last;
  }
  return memberships[0] ?? null;
}

const invalidCredentials = () =>
  new ApiError(401, 'INVALID_CREDENTIALS', 'Email o contraseña incorrectos');

/** Reglas de auth. Sin HTTP: los errores de negocio son ApiError con los códigos de Go. */
@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly repo: AuthRepository,
    private readonly mail: MailService,
    private readonly jwt: JwtManager,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async register(
    name: string,
    email: string,
    password: string,
    tenantName: string,
  ): Promise<{ userId: string; tenantId: string }> {
    const passwordHash = await hashPassword(password);
    const { token, hash } = createOpaqueToken();

    const ids = await this.repo.register({
      name,
      email,
      passwordHash,
      tenantName,
      tokenHash: hash,
      tokenExpiresAt: new Date(Date.now() + VERIFICATION_TTL_MS),
    });

    await this.mail.sendVerificationEmail({ name, email }, token);
    return ids;
  }

  async verifyEmail(token: string): Promise<{ verified: true }> {
    await this.repo.verifyEmail(sha256Hex(token));
    return { verified: true };
  }

  async resendVerification(email: string): Promise<{ message: string }> {
    const { token, hash } = createOpaqueToken();

    const recipient = await this.repo.replaceVerificationToken({
      email,
      tokenHash: hash,
      tokenExpiresAt: new Date(Date.now() + VERIFICATION_TTL_MS),
    });

    if (recipient !== null) {
      await this.mail.sendVerificationEmail(recipient, token);
    }
    return { message: RESEND_VERIFICATION_MESSAGE };
  }

  async login(email: string, password: string): Promise<SessionResponse> {
    const user = await this.repo.findByEmail(email);

    const now = new Date();
    if (user?.lockedUntil && user.lockedUntil.getTime() > now.getTime()) {
      const retryAfter = Math.ceil(
        (user.lockedUntil.getTime() - now.getTime()) / 1000,
      );
      throw new ApiError(
        423,
        'ACCOUNT_LOCKED',
        'Cuenta bloqueada temporalmente',
        { retryAfter },
      );
    }

    if (!user) throw invalidCredentials();

    if (user.activo === false) {
      throw new ApiError(403, 'ACCOUNT_DISABLED', 'Tu cuenta está desactivada');
    }

    if (user.emailVerifiedAt === null) {
      throw new ApiError(
        403,
        'EMAIL_NOT_VERIFIED',
        'Verifica tu email antes de entrar',
      );
    }

    if (!(await passwordMatches(user.passwordHash, password))) {
      try {
        await this.repo.recordFailedLogin(user.id);
      } catch (err) {
        this.logger.error('record failed login', {
          detail: err instanceof Error ? err.message : String(err),
        });
      }
      throw invalidCredentials();
    }

    const memberships = await this.repo.membershipsOf(user.id);
    const active = pickActiveTenant(user.lastTenantId, memberships);
    if (!active) throw invalidCredentials();
    if (active.tenantStatus !== 'active') {
      throw new ApiError(403, 'TENANT_SUSPENDED', 'El tenant está suspendido');
    }

    await this.repo.recordSuccessfulLogin(user.id, active.tenantId);

    const familyId = randomUUID();
    const { token, hash } = createOpaqueToken();
    await this.repo.createRefreshToken({
      userId: user.id,
      tenantId: active.tenantId,
      familyId,
      tokenHash: hash,
      expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
    });

    return this.buildSession(user.id, active, memberships, familyId, token);
  }

  async refresh(refreshToken: string): Promise<SessionResponse> {
    const { token: newToken, hash: newHash } = createOpaqueToken();

    const res = await this.repo.rotateRefreshToken(
      sha256Hex(refreshToken),
      newHash,
      new Date(Date.now() + REFRESH_TTL_MS),
    );

    if (res.status === 'invalid') {
      throw new ApiError(
        401,
        'TOKEN_INVALID',
        'La sesión no es válida; inicia sesión de nuevo',
      );
    }
    if (res.status === 'expired') {
      throw new ApiError(
        401,
        'TOKEN_EXPIRED',
        'La sesión ha caducado; inicia sesión de nuevo',
      );
    }
    if (res.status === 'not_member') {
      throw new ApiError(403, 'NOT_A_MEMBER', 'Ya no perteneces a este tenant');
    }
    if (res.status === 'tenant_suspended') {
      throw new ApiError(403, 'TENANT_SUSPENDED', 'El tenant está suspendido');
    }

    const memberships = await this.repo.membershipsOf(res.userId);
    const active = memberships.find((m) => m.tenantId === res.tenantId);
    if (!active) {
      throw new ApiError(403, 'NOT_A_MEMBER', 'Ya no perteneces a este tenant');
    }

    return this.buildSession(
      res.userId,
      active,
      memberships,
      res.familyId,
      newToken,
    );
  }

  async logout(refreshToken: string): Promise<void> {
    await this.repo.revokeFamilyByTokenHash(sha256Hex(refreshToken));
  }

  async switchTenant(
    auth: AuthContext,
    targetTenantId: string,
  ): Promise<SessionResponse> {
    const memberships = await this.repo.membershipsOf(auth.userId);
    const active = memberships.find((m) => m.tenantId === targetTenantId);
    if (!active) {
      throw new ApiError(403, 'NOT_A_MEMBER', 'No perteneces a este tenant');
    }
    if (active.tenantStatus !== 'active') {
      throw new ApiError(403, 'TENANT_SUSPENDED', 'El tenant está suspendido');
    }

    const newFamilyId = randomUUID();
    const { token, hash } = createOpaqueToken();

    await this.repo.switchTenant(
      auth.userId,
      auth.sessionId,
      newFamilyId,
      targetTenantId,
      hash,
      new Date(Date.now() + REFRESH_TTL_MS),
    );

    return this.buildSession(
      auth.userId,
      active,
      memberships,
      newFamilyId,
      token,
    );
  }

  async forgotPassword(email: string): Promise<{ message: string }> {
    const { token, hash } = createOpaqueToken();

    const recipient = await this.repo.createPasswordResetToken(
      email,
      hash,
      new Date(Date.now() + PASSWORD_RESET_TTL_MS),
    );
    if (recipient !== null) {
      await this.mail.sendPasswordResetEmail(recipient, token);
    }
    return { message: FORGOT_PASSWORD_MESSAGE };
  }

  async resetPassword(
    token: string,
    newPassword: string,
  ): Promise<{ reset: true }> {
    const newPasswordHash = await hashPassword(newPassword);
    await this.repo.resetPassword(
      sha256Hex(token),
      newPasswordHash,
      (currentHash) => passwordMatches(currentHash, newPassword),
    );
    return { reset: true };
  }

  async me(auth: AuthContext): Promise<ProfileResponse> {
    const user = await this.repo.findUserById(auth.userId);
    if (user === null) {
      throw new ApiError(401, 'TOKEN_INVALID', 'La sesión no es válida');
    }

    const memberships = await this.repo.membershipsOf(user.id);
    const active = memberships.find((m) => m.tenantId === auth.tenantId);
    if (!active) {
      throw new ApiError(403, 'NOT_A_MEMBER', 'Ya no perteneces a este tenant');
    }
    if (active.tenantStatus !== 'active') {
      throw new ApiError(403, 'TENANT_SUSPENDED', 'El tenant está suspendido');
    }

    const permissions = await this.repo.permissionsOf(active.roleId);

    return {
      user,
      activeTenant: {
        id: active.tenantId,
        name: active.tenantName,
        role: { id: active.roleId, name: active.roleName },
        permissions,
      },
      memberships: memberships.map((m) => ({
        tenantId: m.tenantId,
        tenantName: m.tenantName,
        roleName: m.roleName,
      })),
    };
  }

  async updateProfile(
    userId: string,
    name: string,
  ): Promise<{ user: UserProfileRecord }> {
    return { user: await this.repo.updateProfile(userId, name) };
  }

  async getExtendedProfile(userId: string): Promise<ExtendedProfileRecord> {
    const profile = await this.repo.findExtendedProfileById(userId);
    if (!profile) {
      throw new ApiError(401, 'TOKEN_INVALID', 'La sesión no es válida');
    }
    return profile;
  }

  updateExtendedProfile(
    userId: string,
    body: UpdateExtendedProfileBody,
  ): Promise<ExtendedProfileRecord> {
    const fullName = [
      body.primerNombre,
      body.segundoNombre,
      body.primerApellido,
      body.segundoApellido,
    ]
      .filter((p): p is string => Boolean(p && p.trim().length > 0))
      .join(' ');
    return this.repo.updateExtendedProfile(userId, body, fullName);
  }

  async changePassword(
    auth: AuthContext,
    currentPassword: string,
    newPassword: string,
  ): Promise<void> {
    if (currentPassword === newPassword) {
      throw new ApiError(
        400,
        'VALIDATION_ERROR',
        'La nueva contraseña debe ser diferente a la actual',
      );
    }
    const newPasswordHash = await hashPassword(newPassword);

    await this.repo.changePassword({
      userId: auth.userId,
      currentSessionId: auth.sessionId,
      newPasswordHash,
      verifyCurrent: (currentHash) =>
        passwordMatches(currentHash, currentPassword),
      matchesCurrent: (currentHash) =>
        passwordMatches(currentHash, newPassword),
    });
  }

  private async buildSession(
    userId: string,
    active: MembershipInfo,
    memberships: MembershipInfo[],
    familyId: string,
    refreshToken: string,
  ): Promise<SessionResponse> {
    const permissions = await this.repo.permissionsOf(active.roleId);
    const accessToken = this.jwt.sign(userId, active.tenantId, familyId);

    return {
      accessToken,
      refreshToken,
      expiresIn: this.config.jwtAccessTtl,
      activeTenant: {
        id: active.tenantId,
        name: active.tenantName,
        role: active.roleName,
        permissions,
      },
      memberships: memberships.map((m) => ({
        tenantId: m.tenantId,
        tenantName: m.tenantName,
        roleId: m.roleId,
        roleName: m.roleName,
      })),
    };
  }
}
