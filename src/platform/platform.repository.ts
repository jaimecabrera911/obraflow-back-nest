import { Injectable } from '@nestjs/common';
import { SYSTEM_ROLES } from '../auth/permissions.js';
import { escapeLike, isoUtc, paginationMeta } from '../common/http/helpers.js';
import { DatabaseService } from '../database/database.service.js';
import type {
  CreatePlatformTenantResponse,
  ListTenantsQuery,
  ListTenantsResponse,
  PlatformTenantDetail,
  PlatformTenantItem,
} from './platform.types.js';

type TenantDetailRow = {
  id: string;
  name: string;
  status: string;
  suspended_at: string | null;
  created_at: string;
  updated_at: string;
};

function toDetail(row: TenantDetailRow): PlatformTenantDetail {
  return {
    id: row.id,
    name: row.name,
    status: row.status,
    suspendedAt: isoUtc(row.suspended_at),
    createdAt: isoUtc(row.created_at),
    updatedAt: isoUtc(row.updated_at),
  };
}

/** SQL de internal/platform/platform.go (PGRepository). */
@Injectable()
export class PlatformRepository {
  constructor(private readonly db: DatabaseService) {}

  async findTenants(query: ListTenantsQuery): Promise<ListTenantsResponse> {
    const where: string[] = [];
    const args: unknown[] = [];

    if (query.status) {
      args.push(query.status);
      where.push(`t.status = $${args.length}`);
    }
    if (query.search !== '') {
      args.push(`%${escapeLike(query.search)}%`);
      where.push(`t.name ILIKE $${args.length}`);
    }
    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

    const countRows = (
      await this.db.query<{ count: number }>(
        `SELECT count(*)::int FROM tenants t ${whereSql}`,
        args,
      )
    ).rows;
    const total = countRows[0]?.count ?? 0;

    const limitIdx = args.length + 1;
    const { rows } = await this.db.query<{
      id: string;
      name: string;
      status: string;
      count: number;
      created_at: string;
    }>(
      `
			SELECT t.id, t.name, t.status, count(m.id)::int, t.created_at
			FROM tenants t
			LEFT JOIN memberships m ON m.tenant_id = t.id
			${whereSql}
			GROUP BY t.id
			ORDER BY t.created_at DESC, t.name ASC
			LIMIT $${limitIdx} OFFSET $${limitIdx + 1}
		`,
      [...args, query.limit, (query.page - 1) * query.limit],
    );

    const data: PlatformTenantItem[] = rows.map((row) => ({
      id: row.id,
      name: row.name,
      status: row.status,
      memberCount: row.count,
      createdAt: isoUtc(row.created_at),
    }));

    return {
      data,
      meta: paginationMeta(query.page, query.limit, total),
    };
  }

  async findTenantById(id: string): Promise<PlatformTenantDetail | null> {
    const { rows } = await this.db.query<TenantDetailRow>(
      `
			SELECT id, name, status, suspended_at, created_at, updated_at
			FROM tenants WHERE id = $1
		`,
      [id],
    );
    const row = rows[0];
    return row === undefined ? null : toDetail(row);
  }

  async isMemberOfTenant(userId: string, tenantId: string): Promise<boolean> {
    const { rows } = await this.db.query<{ exists: boolean }>(
      'SELECT EXISTS (SELECT 1 FROM memberships WHERE user_id = $1 AND tenant_id = $2)',
      [userId, tenantId],
    );
    return rows[0]?.exists ?? false;
  }

  /**
   * Tenant activo + Casa Matriz + roles de sistema + invitación al owner, en una transacción.
   */
  createTenantWithSystemRolesAndInvitation(
    name: string,
    ownerEmail: string,
    superadminUserId: string,
    tokenHash: string,
    expiresAt: Date,
  ): Promise<CreatePlatformTenantResponse> {
    return this.db.transaction(async (tx) => {
      const tenant = (
        await tx.query<{ id: string; name: string; status: string }>(
          `
			INSERT INTO tenants (name, status) VALUES ($1, 'active')
			RETURNING id, name, status
		`,
          [name],
        )
      ).rows[0];
      if (tenant === undefined) throw new Error('INSERT tenants sin filas');

      await tx.query(
        `
			INSERT INTO branches (tenant_id, name, code, is_default, status)
			VALUES ($1, 'Casa Matriz', 'MATRIZ', true, 'active')
		`,
        [tenant.id],
      );

      let ownerRoleId: string | undefined;
      for (const sysRole of SYSTEM_ROLES) {
        const roleRow = (
          await tx.query<{ id: string }>(
            `
				INSERT INTO roles (tenant_id, name, is_system) VALUES ($1, $2, true) RETURNING id
			`,
            [tenant.id, sysRole.name],
          )
        ).rows[0];
        if (roleRow === undefined) throw new Error('INSERT roles sin filas');

        if (sysRole.permissions.length > 0) {
          await tx.query(
            `
				INSERT INTO role_permissions (role_id, permission_key)
				SELECT $1, unnest($2::text[])
			`,
            [roleRow.id, sysRole.permissions],
          );
        }
        if (sysRole.name === 'owner') ownerRoleId = roleRow.id;
      }

      const inv = (
        await tx.query<{ id: string; email: string; expires_at: string }>(
          `
			INSERT INTO invitations (tenant_id, email, role_id, token_hash, invited_by_user_id, expires_at)
			VALUES ($1, $2, $3, $4, $5, $6)
			RETURNING id, email, expires_at
		`,
          [
            tenant.id,
            ownerEmail,
            ownerRoleId,
            tokenHash,
            superadminUserId,
            expiresAt,
          ],
        )
      ).rows[0];
      if (inv === undefined) throw new Error('INSERT invitations sin filas');

      return {
        tenant: { id: tenant.id, name: tenant.name, status: tenant.status },
        invitation: {
          id: inv.id,
          email: inv.email,
          expiresAt: isoUtc(inv.expires_at),
        },
      };
    });
  }

  async suspendTenant(id: string): Promise<PlatformTenantDetail> {
    const { rows } = await this.db.query<TenantDetailRow>(
      `
			UPDATE tenants SET status = 'suspended', suspended_at = $1, updated_at = $1
			WHERE id = $2
			RETURNING id, name, status, suspended_at, created_at, updated_at
		`,
      [new Date(), id],
    );
    return updatedOrFail(rows);
  }

  async reactivateTenant(id: string): Promise<PlatformTenantDetail> {
    const { rows } = await this.db.query<TenantDetailRow>(
      `
			UPDATE tenants SET status = 'active', suspended_at = NULL, updated_at = $1
			WHERE id = $2
			RETURNING id, name, status, suspended_at, created_at, updated_at
		`,
      [new Date(), id],
    );
    return updatedOrFail(rows);
  }
}

/** Como en Go: un UPDATE sin filas es un error interno (el servicio ya comprobó que existe). */
function updatedOrFail(rows: TenantDetailRow[]): PlatformTenantDetail {
  const row = rows[0];
  if (row === undefined) throw new Error('UPDATE tenants sin filas');
  return toDetail(row);
}
