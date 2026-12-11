import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { ZodValidationPipe } from '../common/validation/zod-validation.pipe.js';
import { AuthContext } from '../security/auth-context.js';
import { CurrentAuth, RequirePlatformAdmin } from '../security/decorators.js';
import {
  CreateTenantBody,
  type CreateTenantBodyInput,
  ListTenantsQuerySchema,
  type ListTenantsQueryInput,
  UuidParamPipe,
} from './platform.schemas.js';
import { PlatformService } from './platform.service.js';

const TENANT_ID_MESSAGE = 'El ID del tenant debe ser un UUID válido';

/** Rutas bajo /api/v1/platform/tenants. Todas exigen users.is_platform_admin. */
@Controller('platform/tenants')
export class PlatformController {
  constructor(private readonly service: PlatformService) {}

  @RequirePlatformAdmin()
  @Get()
  list(
    @Query(new ZodValidationPipe(ListTenantsQuerySchema))
    query: ListTenantsQueryInput,
  ) {
    return this.service.listTenants(query);
  }

  @RequirePlatformAdmin()
  @Post()
  create(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(CreateTenantBody)) body: CreateTenantBodyInput,
  ) {
    return this.service.createTenant(auth, body.name, body.ownerEmail);
  }

  @HttpCode(200)
  @RequirePlatformAdmin()
  @Post(':id/suspend')
  suspend(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new UuidParamPipe(TENANT_ID_MESSAGE)) id: string,
  ) {
    return this.service.suspendTenant(auth, id);
  }

  @HttpCode(200)
  @RequirePlatformAdmin()
  @Post(':id/reactivate')
  reactivate(@Param('id', new UuidParamPipe(TENANT_ID_MESSAGE)) id: string) {
    return this.service.reactivateTenant(id);
  }
}
