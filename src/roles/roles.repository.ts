import { Injectable } from '@nestjs/common';
import { ApiError } from '../common/http/api-error.js';
import { isUniqueViolation } from '../common/http/helpers.js';
import { DatabaseService } from '../database/database.service.js';

export interface RoleDetail {
  active: boolean;
  id: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  memberCount: number;
  permissions: string[];
}

export interface RoleItem {
  active: boolean;
  id: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  permissions: string[];
}

export interface RoleRow {
  active: boolean;
  id: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  tenantId: string;
}

export interface RoleInput {
  /** Ausente: no cambia. */
  active?: boolean;
  name: string;
  description: string | null;
  permissions: string[];
}

interface RoleDetailRow {
  active: boolean;
  id: string;
  name: string;
  description: string | null;
  is_system: boolean;
  member_count: number;
}

interface RoleItemRow {
  active: boolean;
  id: string;
  name: string;
  description: string | null;
  is_system: boolean;
}

const duplicateNameError = () =>
  new ApiError(409, 'CONFLICT', 'Ya existe un rol con ese nombre');

/** Equivalente a roles.PGRepository. El tenant siempre llega como parámetro del token. */
@Injectable()
export class RolesRepository {
  constructor(private readonly db: DatabaseService) {}

  async findRolesWithDetails(tenantId: string): Promise<RoleDetail[]> {
    const { rows } = await this.db.query<RoleDetailRow>(
      `
      SELECT ro.id, ro.name, ro.description, ro.is_system, ro.active, count(DISTINCT m.id)::int AS member_count
      FROM roles ro
      LEFT JOIN memberships m ON m.role_id = ro.id AND m.tenant_id = ro.tenant_id
      WHERE ro.tenant_id = $1
      GROUP BY ro.id
      ORDER BY CASE ro.name WHEN 'owner' THEN 1 WHEN 'admin' THEN 2 WHEN 'member' THEN 3 ELSE 4 END, ro.name
    `,
      [tenantId],
    );

    const details: RoleDetail[] = rows.map((row) => ({
      id: row.id,
      name: row.name,
      description: row.description,
      isSystem: row.is_system,
      active: row.active,
      memberCount: row.member_count,
      permissions: [],
    }));
    if (details.length === 0) return details;

    const { rows: permRows } = await this.db.query<{
      role_id: string;
      permission_key: string;
    }>(
      'SELECT role_id, permission_key FROM role_permissions WHERE role_id = ANY($1::uuid[])',
      [details.map((d) => d.id)],
    );

    const permsByRole = new Map<string, string[]>();
    for (const perm of permRows) {
      const list = permsByRole.get(perm.role_id) ?? [];
      list.push(perm.permission_key);
      permsByRole.set(perm.role_id, list);
    }
    for (const detail of details)
      detail.permissions = permsByRole.get(detail.id) ?? [];
    return details;
  }

  async findRoleById(id: string, tenantId: string): Promise<RoleRow | null> {
    const { rows } = await this.db.query<{
      id: string;
      name: string;
      description: string | null;
      is_system: boolean;
      active: boolean;
      tenant_id: string;
    }>(
      'SELECT id, name, description, is_system, active, tenant_id FROM roles WHERE id = $1 AND tenant_id = $2',
      [id, tenantId],
    );
    const row = rows[0];
    if (!row) return null;
    return {
      id: row.id,
      name: row.name,
      description: row.description,
      isSystem: row.is_system,
      active: row.active,
      tenantId: row.tenant_id,
    };
  }

  createRole(tenantId: string, input: RoleInput): Promise<RoleItem> {
    return this.db.transaction(async (tx) => {
      let row: RoleItemRow | undefined;
      try {
        const res = await tx.query<RoleItemRow>(
          `
          INSERT INTO roles (tenant_id, name, description, is_system)
          VALUES ($1, $2, $3, false)
          RETURNING id, name, description, is_system, active
        `,
          [tenantId, input.name, input.description],
        );
        row = res.rows[0];
      } catch (err) {
        if (isUniqueViolation(err)) throw duplicateNameError();
        throw err;
      }
      if (!row) throw new Error('roles: INSERT no devolvió filas');

      if (input.permissions.length > 0)
        await tx.query(
          `
          INSERT INTO role_permissions (role_id, permission_key)
          SELECT $1, unnest($2::text[])
        `,
          [row.id, input.permissions],
        );

      return {
        id: row.id,
        name: row.name,
        description: row.description,
        isSystem: row.is_system,
        active: row.active,
        permissions: [...input.permissions],
      };
    });
  }

  updateRole(
    id: string,
    tenantId: string,
    input: RoleInput,
  ): Promise<RoleItem> {
    return this.db.transaction(async (tx) => {
      let row: RoleItemRow | undefined;
      try {
        const res = await tx.query<RoleItemRow>(
          `
          UPDATE roles SET name = $1, description = $2, updated_at = $3${input.active === undefined ? '' : ', active = $6'}
          WHERE id = $4 AND tenant_id = $5
          RETURNING id, name, description, is_system, active
        `,
          [input.name, input.description, new Date(), id, tenantId, ...(input.active === undefined ? [] : [input.active])],
        );
        row = res.rows[0];
      } catch (err) {
        if (isUniqueViolation(err)) throw duplicateNameError();
        throw err;
      }
      if (!row) throw new Error('roles: UPDATE no devolvió filas');

      await tx.query('DELETE FROM role_permissions WHERE role_id = $1', [id]);
      if (input.permissions.length > 0)
        await tx.query(
          `
          INSERT INTO role_permissions (role_id, permission_key)
          SELECT $1, unnest($2::text[])
        `,
          [id, input.permissions],
        );

      return {
        id: row.id,
        name: row.name,
        description: row.description,
        isSystem: row.is_system,
        active: row.active,
        permissions: [...input.permissions],
      };
    });
  }

  /** Activa o desactiva sin tocar los permisos guardados. */
  async setRoleActive(id: string, tenantId: string, active: boolean): Promise<RoleItem> {
    const { rows } = await this.db.query<RoleItemRow>(
      `UPDATE roles SET active = $3, updated_at = now() WHERE id = $1 AND tenant_id = $2
       RETURNING id, name, description, is_system, active`,
      [id, tenantId, active],
    );
    const row = rows[0];
    if (!row) throw new ApiError(404, 'NOT_FOUND', 'El rol no existe');
    const permissions = await this.db.query<{ permission_key: string }>(
      'SELECT permission_key FROM role_permissions WHERE role_id = $1',
      [id],
    );
    return {
      id: row.id,
      name: row.name,
      description: row.description,
      isSystem: row.is_system,
      active: row.active,
      permissions: permissions.rows.map((p) => p.permission_key),
    };
  }

  async countMembersWithRole(
    roleId: string,
    tenantId: string,
  ): Promise<number> {
    const { rows } = await this.db.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM memberships WHERE role_id = $1 AND tenant_id = $2',
      [roleId, tenantId],
    );
    return rows[0]?.count ?? 0;
  }

  async deleteRole(id: string, tenantId: string): Promise<void> {
    await this.db.query('DELETE FROM roles WHERE id = $1 AND tenant_id = $2', [
      id,
      tenantId,
    ]);
  }
}
