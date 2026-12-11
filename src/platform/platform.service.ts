import { Injectable } from '@nestjs/common';
import { ApiError } from '../common/http/api-error.js';
import { createOpaqueToken } from '../crypto/tokens.js';
import { MailService } from '../mail/mail.service.js';
import type { AuthContext } from '../security/auth-context.js';
import { PlatformRepository } from './platform.repository.js';
import type {
  CreatePlatformTenantResponse,
  ListTenantsQuery,
  ListTenantsResponse,
  PlatformTenantDetail,
} from './platform.types.js';

/** Invitación de 7 días (invitationTTL de Go). */
const INVITATION_TTL_MS = 7 * 24 * 60 * 60_000;

/** Administración de tenants de plataforma (superadmin). Sin HTTP. */
@Injectable()
export class PlatformService {
  constructor(
    private readonly repo: PlatformRepository,
    private readonly mail: MailService,
  ) {}

  listTenants(query: ListTenantsQuery): Promise<ListTenantsResponse> {
    return this.repo.findTenants(query);
  }

  async createTenant(
    auth: AuthContext,
    name: string,
    ownerEmail: string,
  ): Promise<CreatePlatformTenantResponse> {
    const { token, hash } = createOpaqueToken();
    const expiresAt = new Date(Date.now() + INVITATION_TTL_MS);

    const res = await this.repo.createTenantWithSystemRolesAndInvitation(
      name,
      ownerEmail,
      auth.userId,
      hash,
      expiresAt,
    );

    await this.mail.sendInvitationEmail({
      email: ownerEmail,
      tenantName: res.tenant.name,
      roleName: 'owner',
      token,
    });

    return res;
  }

  async suspendTenant(
    auth: AuthContext,
    id: string,
  ): Promise<PlatformTenantDetail> {
    const tenant = await this.repo.findTenantById(id);
    if (tenant === null) {
      throw new ApiError(404, 'NOT_FOUND', 'Tenant no encontrado');
    }
    if (await this.repo.isMemberOfTenant(auth.userId, id)) {
      throw new ApiError(
        409,
        'SELF_TENANT_SUSPEND',
        'No puedes suspender un tenant del que eres miembro',
      );
    }
    if (tenant.status === 'suspended') return tenant; // idempotente
    return this.repo.suspendTenant(id);
  }

  async reactivateTenant(id: string): Promise<PlatformTenantDetail> {
    const tenant = await this.repo.findTenantById(id);
    if (tenant === null) {
      throw new ApiError(404, 'NOT_FOUND', 'Tenant no encontrado');
    }
    if (tenant.status === 'active') return tenant; // idempotente
    return this.repo.reactivateTenant(id);
  }
}
