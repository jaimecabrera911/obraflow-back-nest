import { Injectable } from '@nestjs/common';
import type { AuthContext } from '../security/auth-context.js';
import { TenantResponse, TenantsRepository } from './tenants.repository.js';

/** Equivalente a tenants.Service. El tenant y el rol salen siempre del token. */
@Injectable()
export class TenantsService {
  constructor(private readonly repo: TenantsRepository) {}

  getCurrentTenant(auth: AuthContext): Promise<TenantResponse> {
    return this.repo.findTenantWithRole(auth.tenantId, auth.roleId);
  }

  updateCurrentTenant(
    auth: AuthContext,
    name: string,
  ): Promise<TenantResponse> {
    return this.repo.updateTenantName(auth.tenantId, auth.roleId, name);
  }
}
