import { Body, Controller, Delete, Get, Patch, Put, Res, StreamableFile } from '@nestjs/common';
import type { Response } from 'express';
import { CurrentAuth, RequirePermissions } from '../security/decorators.js';
import type { AuthContext } from '../security/auth-context.js';
import { JsonBodyPipe } from '../common/validation/json-body.pipe.js';
import { TenantsService } from './tenants.service.js';
import { UpdateTenantSchema } from './tenants.schemas.js';
import type { UpdateTenantBody } from './tenants.schemas.js';
import { UpdateTenantProfileSchema, UploadLogoSchema } from './tenant-profile.schemas.js';
import type { UpdateTenantProfileBody, UploadLogoBody } from './tenant-profile.schemas.js';

@Controller('tenants')
export class TenantsController {
  constructor(private readonly service: TenantsService) {}

  @RequirePermissions('tenant.view')
  @Get('current')
  getCurrent(@CurrentAuth() auth: AuthContext) {
    return this.service.getCurrentTenant(auth);
  }

  @RequirePermissions('tenant.manage')
  @Patch('current')
  updateCurrent(
    @CurrentAuth() auth: AuthContext,
    @Body(new JsonBodyPipe(UpdateTenantSchema))
    body: UpdateTenantBody,
  ) {
    return this.service.updateCurrentTenant(auth, body.name);
  }

  @RequirePermissions('tenant.manage')
  @Patch('current/profile')
  updateProfile(
    @CurrentAuth() auth: AuthContext,
    @Body(new JsonBodyPipe(UpdateTenantProfileSchema)) body: UpdateTenantProfileBody,
  ) {
    return this.service.updateProfile(auth, body);
  }

  @RequirePermissions('tenant.manage')
  @Put('current/logo')
  uploadLogo(
    @CurrentAuth() auth: AuthContext,
    @Body(new JsonBodyPipe(UploadLogoSchema)) body: UploadLogoBody,
  ) {
    return this.service.uploadLogo(auth, body);
  }

  @RequirePermissions('tenant.manage')
  @Delete('current/logo')
  deleteLogo(@CurrentAuth() auth: AuthContext) {
    return this.service.deleteLogo(auth);
  }

  @RequirePermissions('tenant.view')
  @Get('current/logo')
  async getLogo(@CurrentAuth() auth: AuthContext, @Res({ passthrough: true }) res: Response) {
    const logo = await this.service.getLogo(auth);
    res.set({
      'Content-Type': logo.contentType,
      'Cache-Control': 'private, max-age=300',
      'X-Content-Type-Options': 'nosniff',
    });
    return new StreamableFile(logo.data, { type: logo.contentType });
  }
}
