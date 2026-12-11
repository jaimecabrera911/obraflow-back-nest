import { Body, Controller, Get, Patch } from '@nestjs/common';
import { CurrentAuth, RequirePermissions } from '../security/decorators.js';
import type { AuthContext } from '../security/auth-context.js';
import { JsonBodyPipe } from '../common/validation/json-body.pipe.js';
import { TenantsService } from './tenants.service.js';
import { UpdateTenantSchema } from './tenants.schemas.js';
import type { UpdateTenantBody } from './tenants.schemas.js';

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
}
