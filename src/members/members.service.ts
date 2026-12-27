import { roleInactiveError } from '../roles/role-inactive.js';
import { CRM_ASSIGNEE_AREAS } from './members.schemas.js';
import type { MemberArea } from './members.schemas.js';

export interface AssignableMember {
  userId: string;
  name: string;
  area: MemberArea | null;
}
import { Injectable, Optional } from '@nestjs/common';
import { ApiError } from '../common/http/api-error.js';
import { hashPassword } from '../crypto/argon2.js';
import { createOpaqueToken } from '../crypto/tokens.js';
import { MailService } from '../mail/mail.service.js';
import type { AuthContext } from '../security/auth-context.js';
import {
  ListMembersResult,
  MemberFullDetail,
  MemberItem,
  MembersRepository,
} from './members.repository.js';
import type {
  CreateMemberBody,
  ListMembersQuery,
  UpdateMemberProfileBody,
} from './members.schemas.js';

const DEFAULT_CREATED_USER_PASSWORD = 'Qwerty.1234*';
const RESET_LINK_TTL_MS = 7 * 24 * 60 * 60_000;

export interface CreateMemberResult {
  member: MemberItem;
  emailSent: boolean;
  activationLink: string | null;
}

/** Igual que strings.EqualFold(name, "owner") del Go. */
const isOwner = (roleName: string): boolean =>
  roleName.toLowerCase() === 'owner';

/** Equivalente a members.Service: reglas de owner, auto-bloqueo y permisos de borrado. */
@Injectable()
export class MembersService {
  constructor(
    private readonly repo: MembersRepository,
    @Optional() private readonly mail?: MailService,
  ) {}

  listMembers(
    auth: AuthContext,
    query: ListMembersQuery,
  ): Promise<ListMembersResult> {
    return this.repo.findMembers(auth.tenantId, query);
  }

  /** Datos mínimos de miembros activos de ventas y administrativa (sin documento, teléfono ni email). */
  async listAssignable(
    auth: AuthContext,
  ): Promise<{ data: AssignableMember[] }> {
    const res = await this.repo.findMembers(auth.tenantId, {
      page: 1,
      limit: 100,
      search: '',
      area: [...CRM_ASSIGNEE_AREAS],
    });
    return {
      data: res.data
        .filter((m) => m.activo !== false)
        .map((m) => ({ userId: m.userId, name: m.name, area: m.area })),
    };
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
    if (targetRole.active === false) throw roleInactiveError();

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

  async createMember(
    auth: AuthContext,
    body: CreateMemberBody,
  ): Promise<CreateMemberResult> {
    const targetRole = await this.repo.findRole(auth.tenantId, body.roleId);
    if (!targetRole) throw new ApiError(404, 'NOT_FOUND', 'Rol no encontrado');
    if (isOwner(targetRole.name)) {
      throw new ApiError(
        400,
        'VALIDATION_ERROR',
        'No se puede asignar el rol owner',
      );
    }
    if (targetRole.active === false) throw roleInactiveError();
    if (!(await this.repo.documentTypeExists(body.tipoDocumento))) {
      throw new ApiError(
        400,
        'VALIDATION_ERROR',
        'Tipo de documento inválido',
      );
    }

    const fullName = [
      body.primerNombre,
      body.segundoNombre,
      body.primerApellido,
      body.segundoApellido,
    ]
      .filter((part): part is string => Boolean(part && part.trim().length > 0))
      .join(' ');

    const passwordHash = await hashPassword(DEFAULT_CREATED_USER_PASSWORD);
    const shouldGenerateLink = Boolean(body.email && body.sendInvitation);
    const { token, hash } = shouldGenerateLink
      ? createOpaqueToken()
      : { token: '', hash: '' };
    const resetExpiresAt = shouldGenerateLink
      ? new Date(Date.now() + RESET_LINK_TTL_MS)
      : null;

    const member = await this.repo.createMemberWithUser({
      tenantId: auth.tenantId,
      fullName,
      passwordHash,
      body,
      resetTokenHash: shouldGenerateLink ? hash : null,
      resetExpiresAt,
    });

    let emailSent = false;
    let activationLink: string | null = null;
    if (shouldGenerateLink && body.email && this.mail) {
      const res = await this.mail.sendPasswordResetEmailWithStatus(
        { name: fullName, email: body.email },
        token,
      );
      emailSent = res.sent;
      activationLink = res.url;
    }

    return { member, emailSent, activationLink };
  }

  async sendMemberPasswordReset(
    auth: AuthContext,
    targetUserId: string,
  ): Promise<{ emailSent: boolean; resetLink: string }> {
    const member = await this.repo.findMember(auth.tenantId, targetUserId);
    if (!member) throw new ApiError(404, 'NOT_FOUND', 'Miembro no encontrado');
    if (!member.email) {
      throw new ApiError(
        400,
        'NO_EMAIL',
        'El usuario no tiene correo registrado',
      );
    }

    const { token, hash } = createOpaqueToken();
    await this.repo.createPasswordResetForMember(
      targetUserId,
      hash,
      new Date(Date.now() + RESET_LINK_TTL_MS),
    );

    if (!this.mail) {
      return { emailSent: false, resetLink: `/restablecer-password?token=${token}` };
    }
    const res = await this.mail.sendPasswordResetEmailWithStatus(
      { name: member.name, email: member.email },
      token,
    );
    return { emailSent: res.sent, resetLink: res.url };
  }

  async getMemberProfile(
    auth: AuthContext,
    targetUserId: string,
  ): Promise<MemberFullDetail> {
    const profile = await this.repo.findMemberProfile(
      auth.tenantId,
      targetUserId,
    );
    if (!profile) {
      throw new ApiError(404, 'NOT_FOUND', 'Miembro no encontrado');
    }
    return profile;
  }

  async updateMemberProfile(
    auth: AuthContext,
    targetUserId: string,
    body: UpdateMemberProfileBody,
  ): Promise<MemberFullDetail> {
    const member = await this.repo.findMember(auth.tenantId, targetUserId);
    if (!member) {
      throw new ApiError(404, 'NOT_FOUND', 'Miembro no encontrado');
    }

    if (!(await this.repo.documentTypeExists(body.tipoDocumento))) {
      throw new ApiError(
        400,
        'VALIDATION_ERROR',
        'Tipo de documento inválido',
      );
    }

    if (body.roleId && body.roleId !== member.roleId) {
      if (targetUserId === auth.userId) {
        throw new ApiError(409, 'CONFLICT', 'No puedes cambiar tu propio rol');
      }
      if (isOwner(member.roleName)) {
        throw new ApiError(
          409,
          'LAST_OWNER',
          'No se puede modificar el rol del propietario',
        );
      }
      const targetRole = await this.repo.findRole(auth.tenantId, body.roleId);
      if (!targetRole) {
        throw new ApiError(404, 'NOT_FOUND', 'Rol no encontrado');
      }
      if (isOwner(targetRole.name)) {
        throw new ApiError(
          400,
          'VALIDATION_ERROR',
          'No se puede asignar el rol owner',
        );
      }
      if (targetRole.active === false) throw roleInactiveError();
    }

    if (body.activo === false) {
      if (targetUserId === auth.userId) {
        throw new ApiError(
          409,
          'CONFLICT',
          'No puedes desactivar tu propio usuario',
        );
      }
      if (isOwner(member.roleName)) {
        throw new ApiError(
          409,
          'LAST_OWNER',
          'No se puede desactivar al propietario del tenant',
        );
      }
    }

    const fullName = [
      body.primerNombre,
      body.segundoNombre,
      body.primerApellido,
      body.segundoApellido,
    ]
      .filter((part): part is string => Boolean(part && part.trim().length > 0))
      .join(' ');

    return this.repo.updateMemberProfile({
      tenantId: auth.tenantId,
      userId: targetUserId,
      fullName,
      body,
    });
  }

  async updateMemberStatus(
    auth: AuthContext,
    targetUserId: string,
    activo: boolean,
  ): Promise<MemberItem> {
    const member = await this.repo.findMember(auth.tenantId, targetUserId);
    if (!member) {
      throw new ApiError(404, 'NOT_FOUND', 'Miembro no encontrado');
    }
    if (!activo) {
      if (targetUserId === auth.userId) {
        throw new ApiError(
          409,
          'CONFLICT',
          'No puedes desactivar tu propio usuario',
        );
      }
      if (isOwner(member.roleName)) {
        throw new ApiError(
          409,
          'LAST_OWNER',
          'No se puede desactivar al propietario del tenant',
        );
      }
    }
    return this.repo.updateMemberStatus(auth.tenantId, targetUserId, activo);
  }
}
