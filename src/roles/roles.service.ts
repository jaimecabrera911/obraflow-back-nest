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

export type PermissionScope = 'PLATFORM' | 'TENANT';

export interface PermissionGroup {
  group: string;
  name: string;
  description: string;
  scope: PermissionScope;
  permissions: PermissionCatalogItem[];
}

interface PermissionGroupMeta {
  group: string;
  name: string;
  description: string;
  scope: PermissionScope;
}

/** Orden fijo de los grupos del catálogo (roles.Service.GetPermissionsCatalog). */
const PERMISSION_GROUPS: readonly PermissionGroupMeta[] = [
  {
    group: 'platform',
    name: 'Plataforma',
    description: 'Administración global de tenants',
    scope: 'PLATFORM',
  },
  {
    group: 'tenant',
    name: 'Empresa',
    description: 'Configuración de la empresa',
    scope: 'TENANT',
  },
  {
    group: 'members',
    name: 'Equipo',
    description: 'Miembros e invitaciones',
    scope: 'TENANT',
  },
  {
    group: 'roles',
    name: 'Roles y permisos',
    description: 'Administración de roles',
    scope: 'TENANT',
  },
  {
    group: 'branches',
    name: 'Sucursales',
    description: 'Sucursales de la empresa',
    scope: 'TENANT',
  },
  {
    group: 'crm',
    name: 'CRM',
    description: 'Clientes, oportunidades, visitas y cotizaciones',
    scope: 'TENANT',
  },
  {
    group: 'designs',
    name: 'Diseños',
    description: 'Propuestas de diseño y galería de avances',
    scope: 'TENANT',
  },
  {
    group: 'catalog',
    name: 'Catálogo',
    description: 'Catálogo de partidas, insumos y precios',
    scope: 'TENANT',
  },
  {
    group: 'budgets',
    name: 'Presupuestos',
    description: 'Presupuestos detallados y márgenes',
    scope: 'TENANT',
  },
  {
    group: 'projects',
    name: 'Obras',
    description: 'Obras y conversión de tratos ganados',
    scope: 'TENANT',
  },
  {
    group: 'costing',
    name: 'Costos',
    description: 'Gastos de obra, recibos y análisis de costos',
    scope: 'TENANT',
  },
  {
    group: 'payments',
    name: 'Cobros',
    description: 'Cuentas por cobrar, hitos y abonos de clientes',
    scope: 'TENANT',
  },
  {
    group: 'treasury',
    name: 'Tesorería',
    description: 'Cuentas bancarias de la empresa y medios de pago',
    scope: 'TENANT',
  },
  {
    group: 'schedule',
    name: 'Cronograma',
    description: 'Tareas, Kanban y Gantt de obra',
    scope: 'TENANT',
  },
  {
    group: 'timeclock',
    name: 'Reloj de horas',
    description: 'Registro, aprobación y costo de horas de mano de obra',
    scope: 'TENANT',
  },
  {
    group: 'dailylogs',
    name: 'Bitácora',
    description: 'Bitácora diaria de obra y reportes',
    scope: 'TENANT',
  },
];

/** Equivalente a roles.Service. El tenant y el rol del solicitante llegan como parámetros. */
@Injectable()
export class RolesService {
  constructor(private readonly repo: RolesRepository) {}

  getPermissionsCatalog(): PermissionGroup[] {
    const grouped = new Map<string, PermissionCatalogItem[]>(
      PERMISSION_GROUPS.map((meta) => [meta.group, []]),
    );
    for (const perm of PERMISSIONS_CATALOG)
      grouped
        .get(perm.group)
        ?.push({ key: perm.key, description: perm.description });

    return PERMISSION_GROUPS.map((meta) => ({
      group: meta.group,
      name: meta.name,
      description: meta.description,
      scope: meta.scope,
      permissions: grouped.get(meta.group) ?? [],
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

  async setRoleActive(tenantId: string, userRoleId: string, roleId: string, active: boolean): Promise<RoleItem> {
    const role = await this.repo.findRoleById(roleId, tenantId);
    if (!role) throw new ApiError(404, 'NOT_FOUND', 'El rol no existe');
    if (!active) {
      if (role.isSystem) throw new ApiError(403, 'FORBIDDEN', 'No se pueden desactivar roles de sistema');
      if (role.id === userRoleId)
        throw new ApiError(409, 'SELF_ROLE_DEACTIVATE', 'No puedes desactivar el rol que tienes asignado');
    }
    return this.repo.setRoleActive(roleId, tenantId, active);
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
