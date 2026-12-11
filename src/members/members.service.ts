import { Injectable } from '@nestjs/common';
import { ApiError } from '../common/http/api-error.js';
import type { AuthContext } from '../security/auth-context.js';
import {
  ListMembersResult,
  MemberItem,
  MembersRepository,
} from './members.repository.js';
import type { ListMembersQuery } from './members.schemas.js';

/** Igual que strings.EqualFold(name, "owner") del Go. */
const isOwner = (roleName: string): boolean =>
  roleName.toLowerCase() === 'owner';

/** Equivalente a members.Service: reglas de owner, auto-bloqueo y permisos de borrado. */
@Injectable()
export class MembersService {
  constructor(private readonly repo: MembersRepository) {}

  listMembers(
    auth: AuthContext,
    query: ListMembersQuery,
  ): Promise<ListMembersResult> {
    return this.repo.findMembers(auth.tenantId, query);
  }

  async updateRole(
    auth: AuthContext,
    targetUserId: string,
    roleId: string,
  ): Promise<MemberItem> {
    const member = await this.repo.findMember(auth.tenantId, targetUserId);
    if (!member) throw new ApiError(404, 'NOT_FOUND', 'Miembro no encontrado');
    if (targetUserId === auth.userId)
      throw new ApiError(409, 'CONFLICT', 'No puedes cambiar tu propio rol');
    if (isOwner(member.roleName))
      throw new ApiError(
        409,
        'LAST_OWNER',
        'No se puede modificar el rol del propietario',
      );

    const targetRole = await this.repo.findRole(auth.tenantId, roleId);
    if (!targetRole) throw new ApiError(404, 'NOT_FOUND', 'Rol no encontrado');
    if (isOwner(targetRole.name))
      throw new ApiError(
        400,
        'VALIDATION_ERROR',
        'No se puede asignar el rol owner',
      );

    return this.repo.updateMemberRole(auth.tenantId, targetUserId, roleId);
  }

  async deleteMember(auth: AuthContext, targetUserId: string): Promise<void> {
    // Cualquiera puede salir del tenant; quitar a otro exige members.remove.
    if (targetUserId !== auth.userId && !auth.hasPermission('members.remove'))
      throw new ApiError(403, 'FORBIDDEN', 'No tienes los permisos necesarios');

    const member = await this.repo.findMember(auth.tenantId, targetUserId);
    if (!member) throw new ApiError(404, 'NOT_FOUND', 'Miembro no encontrado');
    if (isOwner(member.roleName))
      throw new ApiError(
        409,
        'LAST_OWNER',
        'No se puede eliminar al propietario del tenant',
      );

    await this.repo.deleteMember(auth.tenantId, targetUserId);
  }
}
