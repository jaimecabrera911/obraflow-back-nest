import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Query,
} from '@nestjs/common';
import { ZodValidationPipe } from '../common/validation/zod-validation.pipe.js';
import type { AuthContext } from '../security/auth-context.js';
import { CurrentAuth, RequirePermissions } from '../security/decorators.js';
import { JsonBodyPipe } from '../common/validation/json-body.pipe.js';
import { ParseUuidPipe } from './members.pipes.js';
import type {
  ListMembersQuery,
  UpdateMemberRoleBody,
} from './members.schemas.js';
import {
  ListMembersQuerySchema,
  USER_ID_MESSAGE,
  UpdateMemberRoleSchema,
} from './members.schemas.js';
import { MembersService } from './members.service.js';

@Controller('members')
export class MembersController {
  constructor(private readonly service: MembersService) {}

  @RequirePermissions('members.view')
  @Get()
  listMembers(
    @CurrentAuth() auth: AuthContext,
    @Query(new ZodValidationPipe(ListMembersQuerySchema))
    query: ListMembersQuery,
  ) {
    return this.service.listMembers(auth, query);
  }

  @RequirePermissions('members.update_role')
  @Patch(':userId')
  updateMemberRole(
    @CurrentAuth() auth: AuthContext,
    @Param('userId', new ParseUuidPipe(USER_ID_MESSAGE)) userId: string,
    @Body(new JsonBodyPipe(UpdateMemberRoleSchema))
    body: UpdateMemberRoleBody,
  ) {
    return this.service.updateRole(auth, userId, body.roleId);
  }

  // Sin permiso fijo: el servicio exige members.remove salvo para la propia membresía.
  @RequirePermissions()
  @HttpCode(204)
  @Delete(':userId')
  async deleteMember(
    @CurrentAuth() auth: AuthContext,
    @Param('userId', new ParseUuidPipe(USER_ID_MESSAGE)) userId: string,
  ): Promise<void> {
    await this.service.deleteMember(auth, userId);
  }
}
