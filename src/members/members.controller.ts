import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ZodValidationPipe } from '../common/validation/zod-validation.pipe.js';
import type { AuthContext } from '../security/auth-context.js';
import { CurrentAuth, RequirePermissions } from '../security/decorators.js';
import { JsonBodyPipe } from '../common/validation/json-body.pipe.js';
import { ParseUuidPipe } from './members.pipes.js';
import type {
  CreateMemberBody,
  ListMembersQuery,
  UpdateMemberProfileBody,
  UpdateMemberRoleBody,
  UpdateMemberStatusBody,
} from './members.schemas.js';
import {
  CreateMemberSchema,
  ListMembersQuerySchema,
  USER_ID_MESSAGE,
  UpdateMemberProfileSchema,
  UpdateMemberRoleSchema,
  UpdateMemberStatusSchema,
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

  /** Responsables posibles de un trato del CRM (ventas y administrativa); solo requiere ver tratos. */
  @RequirePermissions('crm.deals.view')
  @Get('assignable')
  listAssignable(@CurrentAuth() auth: AuthContext) {
    return this.service.listAssignable(auth);
  }

  @RequirePermissions('members.invite')
  @Post()
  createMember(
    @CurrentAuth() auth: AuthContext,
    @Body(new JsonBodyPipe(CreateMemberSchema)) body: CreateMemberBody,
  ) {
    return this.service.createMember(auth, body);
  }

  @HttpCode(200)
  @RequirePermissions('members.invite')
  @Post(':userId/send-password-reset')
  sendPasswordReset(
    @CurrentAuth() auth: AuthContext,
    @Param('userId', new ParseUuidPipe(USER_ID_MESSAGE)) userId: string,
  ) {
    return this.service.sendMemberPasswordReset(auth, userId);
  }

  @RequirePermissions('members.view')
  @Get(':userId')
  getMember(
    @CurrentAuth() auth: AuthContext,
    @Param('userId', new ParseUuidPipe(USER_ID_MESSAGE)) userId: string,
  ) {
    return this.service.getMemberProfile(auth, userId);
  }

  @RequirePermissions('members.invite')
  @Patch(':userId/profile')
  updateMemberProfile(
    @CurrentAuth() auth: AuthContext,
    @Param('userId', new ParseUuidPipe(USER_ID_MESSAGE)) userId: string,
    @Body(new JsonBodyPipe(UpdateMemberProfileSchema))
    body: UpdateMemberProfileBody,
  ) {
    return this.service.updateMemberProfile(auth, userId, body);
  }

  @RequirePermissions('members.invite')
  @Patch(':userId/status')
  updateMemberStatus(
    @CurrentAuth() auth: AuthContext,
    @Param('userId', new ParseUuidPipe(USER_ID_MESSAGE)) userId: string,
    @Body(new JsonBodyPipe(UpdateMemberStatusSchema))
    body: UpdateMemberStatusBody,
  ) {
    return this.service.updateMemberStatus(auth, userId, body.activo);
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
