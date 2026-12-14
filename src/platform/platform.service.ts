import { Injectable } from '@nestjs/common';
import { ApiError } from '../common/http/api-error.js';
import { createOpaqueToken } from '../crypto/tokens.js';
import { MailService } from '../mail/mail.service.js';
import type { AuthContext } from '../security/auth-context.js';
import { PlatformRepository } from './platform.repository.js';
import type {
  CreatedInvitationSummary,
  CreatePlatformTenantResponse,
  ListPlatformUsersResponse,
  ListTenantsQuery,
  ListTenantsResponse,
  ListUsersQuery,
  PlatformTenantDetail,
  PlatformTenantOverview,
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

  async getTenantOverview(id: string): Promise<PlatformTenantOverview> {
    const overview = await this.repo.findTenantOverview(id);
    if (overview === null) {
      throw new ApiError(404, 'NOT_FOUND', 'Tenant no encontrado');
    }
    return overview;
  }

  async resendOwnerInvitation(id: string): Promise<CreatedInvitationSummary> {
    const tenant = await this.repo.findTenantById(id);
    if (tenant === null) {
      throw new ApiError(404, 'NOT_FOUND', 'Tenant no encontrado');
    }
    const { token, hash } = createOpaqueToken();
    const expiresAt = new Date(Date.now() + INVITATION_TTL_MS);
    const updated = await this.repo.resendOwnerInvitation(id, hash, expiresAt);
    if (updated === null) {
      throw new ApiError(
        404,
        'NOT_FOUND',
        'No hay invitación pendiente de owner para este tenant',
      );
    }

    await this.mail.sendInvitationEmail({
      email: updated.email,
      tenantName: updated.tenantName,
      roleName: 'owner',
      token,
    });

    return {
      id: updated.id,
      email: updated.email,
      expiresAt: updated.expiresAt,
    };
  }

  async deleteTenant(auth: AuthContext, id: string): Promise<void> {
    const tenant = await this.repo.findTenantById(id);
    if (tenant === null) {
      throw new ApiError(404, 'NOT_FOUND', 'Tenant no encontrado');
    }
    if (await this.repo.isMemberOfTenant(auth.userId, id)) {
      throw new ApiError(
        409,
        'SELF_TENANT_DELETE',
        'No puedes eliminar un tenant del que eres miembro',
      );
    }
    const members = await this.repo.countMembersOfTenant(id);
    if (members > 0) {
      throw new ApiError(
        409,
        'TENANT_NOT_EMPTY',
        'El tenant tiene miembros activos y no se puede eliminar',
      );
    }
    await this.repo.deleteTenantById(id);
  }

  listPlatformUsers(query: ListUsersQuery): Promise<ListPlatformUsersResponse> {
    return this.repo.findPlatformUsers(query);
  }

  async unlockUser(userId: string): Promise<{ id: string; unlocked: boolean }> {
    const ok = await this.repo.unlockUser(userId);
    if (!ok) {
      throw new ApiError(404, 'NOT_FOUND', 'Usuario no encontrado');
    }
    return { id: userId, unlocked: true };
  }
}
