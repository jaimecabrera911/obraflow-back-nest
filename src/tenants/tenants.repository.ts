import { Injectable } from '@nestjs/common';
import { ApiError } from '../common/http/api-error.js';
import { isoUtc } from '../common/http/helpers.js';
import { DatabaseService } from '../database/database.service.js';

export interface TenantResponse {
  id: string;
  name: string;
  status: string;
  createdAt: string;
  role: string;
}

interface TenantWithRoleRow {
  id: string;
  name: string;
  status: string;
  created_at: string;
  role_name: string | null;
}

interface UpdatedTenantRow {
  id: string;
  name: string;
  status: string;
  created_at: string;
}

/**
 * Equivalente a tenants.PGRepository. Como en Go, las comprobaciones de 404 y de tenant
 * suspendido viven aquí (la de UPDATE va dentro de la transacción).
 */
@Injectable()
export class TenantsRepository {
  constructor(private readonly db: DatabaseService) {}

  async findTenantWithRole(
    tenantId: string,
    roleId: string,
  ): Promise<TenantResponse> {
    const { rows } = await this.db.query<TenantWithRoleRow>(
      `
      SELECT t.id, t.name, t.status, t.created_at, ro.name AS role_name
      FROM tenants t
      LEFT JOIN roles ro ON ro.id = $2
      WHERE t.id = $1
    `,
      [tenantId, roleId],
    );
    const row = rows[0];
    if (!row) throw new ApiError(404, 'NOT_FOUND', 'El tenant no existe');
    if (row.status !== 'active')
      throw new ApiError(403, 'TENANT_SUSPENDED', 'El tenant está suspendido');

    return {
      id: row.id,
      name: row.name,
      status: row.status,
      createdAt: isoUtc(row.created_at),
      role: row.role_name ?? '',
    };
  }

  updateTenantName(
    tenantId: string,
    roleId: string,
    name: string,
  ): Promise<TenantResponse> {
    return this.db.transaction(async (tx) => {
      const statusRow = (
        await tx.query<{ status: string }>(
          'SELECT status FROM tenants WHERE id = $1',
          [tenantId],
        )
      ).rows[0];
      if (!statusRow)
        throw new ApiError(404, 'NOT_FOUND', 'El tenant no existe');
      if (statusRow.status !== 'active')
        throw new ApiError(
          403,
          'TENANT_SUSPENDED',
          'El tenant está suspendido',
        );

      const updated = (
        await tx.query<UpdatedTenantRow>(
          `
          UPDATE tenants SET name = $1, updated_at = now()
          WHERE id = $2
          RETURNING id, name, status, created_at
        `,
          [name, tenantId],
        )
      ).rows[0];
      if (!updated) throw new Error('tenants: UPDATE no devolvió filas');

      // Igual que en Go: si el rol no existe, role queda vacío (no es un error).
      const roleRow = (
        await tx.query<{ name: string }>(
          'SELECT name FROM roles WHERE id = $1',
          [roleId],
        )
      ).rows[0];

      return {
        id: updated.id,
        name: updated.name,
        status: updated.status,
        createdAt: isoUtc(updated.created_at),
        role: roleRow?.name ?? '',
      };
    });
  }
}
