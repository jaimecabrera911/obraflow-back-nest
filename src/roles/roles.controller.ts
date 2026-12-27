import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import type { AuthContext } from '../security/auth-context.js';
import {
  CurrentAuth,
  RequireAnyPermissions,
  RequirePermissions,
} from '../security/decorators.js';
import { RoleBodySchema, RolePatchSchema, ROLE_ID_MESSAGE } from './roles.schemas.js';
import type { RoleBody, RolePatch } from './roles.schemas.js';
import { JsonBodyPipe } from '../common/validation/json-body.pipe.js';
import { ParseUuidPipe } from './roles.pipes.js';
import type { RoleInput } from './roles.repository.js';
import { RolesService } from './roles.service.js';

function toRoleInput(body: RoleBody): RoleInput {
  return {
    name: body.name,
    description: body.description ?? null,
    permissions: body.permissions ?? [],
  };
}

/**
 * Rutas de roles y catálogo. Van a la raíz de /api/v1 (como en Go): /permissions y /roles.
 */
@Controller()
export class RolesController {
  constructor(private readonly service: RolesService) {}

  @RequireAnyPermissions('roles.view', 'roles.manage')
  @Get('permissions')
  getPermissions() {
    return { data: this.service.getPermissionsCatalog() };
  }

  @RequireAnyPermissions('roles.view', 'roles.manage')
  @Get('roles')
  async getRoles(@CurrentAuth() auth: AuthContext) {
    return { data: await this.service.getRoles(auth.tenantId) };
  }

  @RequirePermissions('roles.manage')
  @Post('roles')
  createRole(
    @CurrentAuth() auth: AuthContext,
    @Body(new JsonBodyPipe(RoleBodySchema)) body: RoleBody,
  ) {
    return this.service.createRole(auth.tenantId, toRoleInput(body));
  }

  @RequirePermissions('roles.manage')
  @Patch('roles/:id')
  updateRole(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUuidPipe(ROLE_ID_MESSAGE)) roleId: string,
    @Body(new JsonBodyPipe(RolePatchSchema)) body: RolePatch,
  ) {
    if (body.toggle) return this.service.setRoleActive(auth.tenantId, auth.roleId, roleId, body.active);
    return this.service.updateRole(auth.tenantId, auth.roleId, roleId, {
      ...toRoleInput(body.role),
      ...(body.active === undefined ? {} : { active: body.active }),
    });
  }

  @RequirePermissions('roles.manage')
  @HttpCode(204)
  @Delete('roles/:id')
  async deleteRole(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUuidPipe(ROLE_ID_MESSAGE)) roleId: string,
  ): Promise<void> {
    await this.service.deleteRole(auth.tenantId, roleId);
  }
}
