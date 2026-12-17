import { Injectable } from '@nestjs/common';
import { ApiError, validationError } from '../common/http/api-error.js';
import type { AuthContext } from '../security/auth-context.js';
import { TenantResponse, TenantsRepository } from './tenants.repository.js';
import { MAX_LOGO_BYTES, sniffLogoMime } from './tenant-profile.schemas.js';
import type { UpdateTenantProfileBody, UploadLogoBody } from './tenant-profile.schemas.js';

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

  updateProfile(auth: AuthContext, body: UpdateTenantProfileBody): Promise<TenantResponse> {
    return this.repo.updateProfile(auth.tenantId, auth.roleId, body);
  }

  async uploadLogo(auth: AuthContext, body: UploadLogoBody): Promise<TenantResponse> {
    const data = Buffer.from(body.dataBase64.replace(/^data:[^,]+,/, ''), 'base64');
    if (data.length === 0 || data.length > MAX_LOGO_BYTES)
      throw validationError('Datos inválidos', [{ path: 'dataBase64', message: 'El logo debe pesar máximo 1 MB' }]);
    const real = sniffLogoMime(data);
    if (!real)
      throw validationError('Datos inválidos', [{ path: 'contentType', message: 'El archivo no es una imagen PNG, JPG o WebP válida' }]);
    return this.repo.setLogo(auth.tenantId, auth.roleId, real, data);
  }

  deleteLogo(auth: AuthContext): Promise<TenantResponse> {
    return this.repo.clearLogo(auth.tenantId, auth.roleId);
  }

  async getLogo(auth: AuthContext) {
    const logo = await this.repo.findLogo(auth.tenantId);
    if (!logo) throw new ApiError(404, 'NOT_FOUND', 'La empresa no tiene logo');
    return logo;
  }
}
