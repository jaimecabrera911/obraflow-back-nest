import { Injectable } from '@nestjs/common';
import { ApiError } from '../common/http/api-error.js';
import { PERMISSIONS_CATALOG } from '../auth/permissions.js';
import {
  RoleDetail,
  RoleInput,
  RoleItem,
  RolesRepository,
} from './roles.repository.js';

export interface PermissionCatalogItem {
  key: string;
  description: string;
}

export interface PermissionGroup {
  group: string;
  permissions: PermissionCatalogItem[];
}

/** Orden fijo de los grupos del catálogo (roles.Service.GetPermissionsCatalog). */
const GROUPS_ORDER = [
  'tenant',
  'members',
  'roles',
  'branches',
  'crm',
  'projects',
] as const;

/** Equivalente a roles.Service. El tenant y el rol del solicitante llegan como parámetros. */
@Injectable()
export class RolesService {
  constructor(private readonly repo: RolesRepository) {}

  getPermissionsCatalog(): PermissionGroup[] {
    const grouped = new Map<string, PermissionCatalogItem[]>(
      GROUPS_ORDER.map((group) => [group, []]),
    );
    for (const perm of PERMISSIONS_CATALOG)
      grouped
        .get(perm.group)
        ?.push({ key: perm.key, description: perm.description });

    return GROUPS_ORDER.map((group) => ({
      group,
      permissions: grouped.get(group) ?? [],
    }));
  }

  getRoles(tenantId: string): Promise<RoleDetail[]> {
    return this.repo.findRolesWithDetails(tenantId);
  }

  createRole(tenantId: string, input: RoleInput): Promise<RoleItem> {
    return this.repo.createRole(tenantId, input);
  }

  async updateRole(
    tenantId: string,
    userRoleId: string,
    roleId: string,
    input: RoleInput,
  ): Promise<RoleItem> {
    const role = await this.repo.findRoleById(roleId, tenantId);
    if (!role) throw new ApiError(404, 'NOT_FOUND', 'El rol no existe');
    if (role.isSystem)
      throw new ApiError(
        403,
        'FORBIDDEN',
        'No se pueden editar roles de sistema',
      );
    if (role.id === userRoleId)
      throw new ApiError(
        409,
        'SELF_ROLE_EDIT',
        'No puedes editar tu propio rol',
      );
    return this.repo.updateRole(roleId, tenantId, input);
  }

  async deleteRole(tenantId: string, roleId: string): Promise<void> {
    const role = await this.repo.findRoleById(roleId, tenantId);
    if (!role) throw new ApiError(404, 'NOT_FOUND', 'El rol no existe');
    if (role.isSystem)
      throw new ApiError(
        403,
        'FORBIDDEN',
        'No se pueden borrar roles de sistema',
      );
    const memberCount = await this.repo.countMembersWithRole(roleId, tenantId);
    if (memberCount > 0)
      throw new ApiError(
        409,
        'ROLE_IN_USE',
        'El rol está asignado a miembros y no se puede borrar',
      );
    await this.repo.deleteRole(roleId, tenantId);
  }
}
