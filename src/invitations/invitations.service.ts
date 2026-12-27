import { roleInactiveError } from '../roles/role-inactive.js';
import type { MemberArea } from '../members/members.schemas.js';
import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/config.js';
import { ApiError } from '../common/http/api-error.js';
import { sha256Hex, createOpaqueToken } from '../crypto/tokens.js';
import { JwtManager } from '../crypto/jwt.js';
import { MailService } from '../mail/mail.service.js';
import type { AuthContext } from '../security/auth-context.js';
import type { SessionResponse } from '../auth/auth.types.js';
import type { AcceptInvitationBodyInput } from './invitations.schemas.js';
import { InvitationsRepository } from './invitations.repository.js';
import type {
  AcceptResult,
  InvitationResponse,
  PendingInvitationItem,
} from './invitations.types.js';

/** Invitación de 7 días (invitationTTL de Go). */
const INVITATION_TTL_MS = 7 * 24 * 60 * 60_000;
/** Nombre que se usa en el correo si la empresa no se puede leer (como en Go). */
const FALLBACK_TENANT_NAME = 'la empresa';

/** Reglas de invitaciones. Sin HTTP: los errores de negocio son ApiError con los códigos de Go. */
@Injectable()
export class InvitationsService {
  constructor(
    private readonly repo: InvitationsRepository,
    private readonly mail: MailService,
    private readonly jwt: JwtManager,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async createInvitation(
    auth: AuthContext,
    email: string,
    roleId: string,
    area: MemberArea | null = null,
  ): Promise<InvitationResponse> {
    const role = await this.repo.findRoleInTenant(roleId, auth.tenantId);
    if (role === null) {
      throw new ApiError(
        404,
        'NOT_FOUND',
        'El rol no existe en el tenant activo',
      );
    }
    if (role.name.toLowerCase() === 'owner') {
      throw new ApiError(
        400,
        'VALIDATION_ERROR',
        'No se puede invitar con el rol owner',
      );
    }
    if (role.active === false) throw roleInactiveError();

    if (await this.repo.isMemberOfTenantByEmail(email, auth.tenantId)) {
      throw new ApiError(
        409,
        'ALREADY_MEMBER',
        'El usuario ya es miembro de este tenant',
      );
    }

    if (await this.repo.hasActivePendingInvitation(email, auth.tenantId)) {
      throw new ApiError(
        409,
        'INVITATION_PENDING',
        'Ya existe una invitación pendiente para este email',
      );
    }

    // El token viaja solo en el correo; en BD se guarda su hash.
    const { token, hash } = createOpaqueToken();
    const expiresAt = new Date(Date.now() + INVITATION_TTL_MS);

    const created = await this.repo.createInvitation(
      auth.tenantId,
      email,
      roleId,
      hash,
      auth.userId,
      expiresAt,
      area,
    );

    const tenantName = await this.tenantNameOrFallback(auth.tenantId);
    await this.mail.sendInvitationEmail({
      email,
      tenantName,
      roleName: role.name,
      token,
    });

    return created;
  }

  listInvitations(tenantId: string): Promise<PendingInvitationItem[]> {
    return this.repo.listPendingInvitations(tenantId);
  }

  async cancelInvitation(tenantId: string, id: string): Promise<void> {
    const deleted = await this.repo.deleteInvitation(id, tenantId);
    if (!deleted) {
      throw new ApiError(404, 'NOT_FOUND', 'Invitación no encontrada');
    }
  }

  async acceptInvitation(
    token: string,
    name: string | null | undefined,
    password: string | null | undefined,
    profile?: Partial<AcceptInvitationBodyInput>,
  ): Promise<AcceptResult> {
    const res = await this.repo.acceptInvitation(
      sha256Hex(token),
      name,
      password,
      profile,
    );

    if (res.branch === 'existing') {
      return {
        status: 'existing',
        tenant: { tenantId: res.tenantId, tenantName: res.tenantName },
      };
    }

    const session: SessionResponse = {
      accessToken: this.jwt.sign(res.userId, res.tenantId, res.familyId),
      refreshToken: res.refreshToken,
      expiresIn: this.config.jwtAccessTtl,
      activeTenant: {
        id: res.tenantId,
        name: res.tenantName,
        role: res.roleName,
        permissions: res.permissions,
      },
      memberships: [
        {
          tenantId: res.tenantId,
          tenantName: res.tenantName,
          roleId: res.roleId,
          roleName: res.roleName,
        },
      ],
    };
    return { status: 'created', session };
  }

  /**
   * Como en Go: si no se puede leer el nombre (incluido un error de BD), el correo usa
   * "la empresa" y la invitación sigue creada. El error de BD no se propaga.
   */
  private async tenantNameOrFallback(tenantId: string): Promise<string> {
    try {
      return (await this.repo.findTenantName(tenantId)) ?? FALLBACK_TENANT_NAME;
    } catch {
      return FALLBACK_TENANT_NAME;
    }
  }
}
