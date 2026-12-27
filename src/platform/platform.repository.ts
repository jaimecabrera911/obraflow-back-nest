import { Injectable } from '@nestjs/common';
import { seedFieldRoles } from '../auth/field-roles.js';
import { SYSTEM_ROLES } from '../auth/permissions.js';
import { escapeLike, isoUtc, paginationMeta } from '../common/http/helpers.js';
import { DatabaseService } from '../database/database.service.js';
import type {
  CreatedInvitationSummary,
  CreatePlatformTenantResponse,
  ListPlatformUsersResponse,
  ListTenantsQuery,
  ListTenantsResponse,
  ListUsersQuery,
  PlatformTenantDetail,
  PlatformTenantItem,
  PlatformTenantOverview,
  PlatformUserItem,
  PlatformUserMembership,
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
    const where: string[] = [
      `NOT EXISTS (
        SELECT 1 FROM memberships pm
        JOIN users pu ON pu.id = pm.user_id
        WHERE pm.tenant_id = t.id AND pu.is_platform_admin = true
      )`,
    ];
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

      await seedFieldRoles((sql, params) => tx.query(sql, params), tenant.id);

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

  async findTenantOverview(id: string): Promise<PlatformTenantOverview | null> {
    const tenant = await this.findTenantById(id);
    if (tenant === null) return null;

    const [membersRes, invRes, usageRes] = await Promise.all([
      this.db.query<{
        user_id: string;
        name: string;
        email: string;
        role_name: string;
        joined_at: string;
      }>(
        `
        SELECT u.id AS user_id, u.name, u.email, ro.name AS role_name, m.created_at AS joined_at
        FROM memberships m
        JOIN users u ON u.id = m.user_id
        JOIN roles ro ON ro.id = m.role_id
        WHERE m.tenant_id = $1
        ORDER BY m.created_at ASC
      `,
        [id],
      ),
      this.db.query<{
        id: string;
        email: string;
        role_name: string;
        created_at: string;
        expires_at: string;
      }>(
        `
        SELECT i.id, i.email, ro.name AS role_name, i.created_at, i.expires_at
        FROM invitations i
        JOIN roles ro ON ro.id = i.role_id
        WHERE i.tenant_id = $1 AND i.accepted_at IS NULL
        ORDER BY i.created_at DESC
      `,
        [id],
      ),
      this.db.query<{
        projects_count: number;
        deals_count: number;
        budgets_count: number;
      }>(
        `
        SELECT
          (SELECT count(*)::int FROM projects WHERE tenant_id = $1) AS projects_count,
          (SELECT count(*)::int FROM crm_deals WHERE tenant_id = $1) AS deals_count,
          (SELECT count(*)::int FROM budgets WHERE tenant_id = $1) AS budgets_count
      `,
        [id],
      ),
    ]);

    const usageRow = usageRes.rows[0];
    return {
      tenant,
      members: membersRes.rows.map((r) => ({
        userId: r.user_id,
        name: r.name,
        email: r.email,
        roleName: r.role_name,
        joinedAt: isoUtc(r.joined_at),
      })),
      pendingInvitations: invRes.rows.map((r) => ({
        id: r.id,
        email: r.email,
        roleName: r.role_name,
        createdAt: isoUtc(r.created_at),
        expiresAt: isoUtc(r.expires_at),
      })),
      usage: {
        projectsCount: usageRow?.projects_count ?? 0,
        dealsCount: usageRow?.deals_count ?? 0,
        budgetsCount: usageRow?.budgets_count ?? 0,
      },
    };
  }

  async countMembersOfTenant(tenantId: string): Promise<number> {
    const { rows } = await this.db.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM memberships WHERE tenant_id = $1',
      [tenantId],
    );
    return rows[0]?.count ?? 0;
  }

  async deleteTenantById(id: string): Promise<void> {
    await this.db.query('DELETE FROM tenants WHERE id = $1', [id]);
  }

  async resendOwnerInvitation(
    tenantId: string,
    tokenHash: string,
    expiresAt: Date,
  ): Promise<
    (CreatedInvitationSummary & { tenantName: string }) | null
  > {
    const { rows } = await this.db.query<{
      id: string;
      email: string;
      expires_at: string;
      tenant_name: string;
    }>(
      `
      WITH target AS (
        SELECT i.id, t.name AS tenant_name
        FROM invitations i
        JOIN roles ro ON ro.id = i.role_id
        JOIN tenants t ON t.id = i.tenant_id
        WHERE i.tenant_id = $1 AND i.accepted_at IS NULL AND ro.name = 'owner'
        ORDER BY i.created_at DESC
        LIMIT 1
      )
      UPDATE invitations i
      SET token_hash = $2, expires_at = $3
      FROM target
      WHERE i.id = target.id
      RETURNING i.id, i.email, i.expires_at, target.tenant_name
    `,
      [tenantId, tokenHash, expiresAt],
    );
    const row = rows[0];
    if (!row) return null;
    return {
      id: row.id,
      email: row.email,
      expiresAt: isoUtc(row.expires_at),
      tenantName: row.tenant_name,
    };
  }

  async findPlatformUsers(
    query: ListUsersQuery,
  ): Promise<ListPlatformUsersResponse> {
    const where: string[] = [];
    const args: unknown[] = [];

    if (query.search !== '') {
      args.push(`%${escapeLike(query.search)}%`);
      where.push(`(u.name ILIKE $${args.length} OR u.email ILIKE $${args.length})`);
    }
    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

    const countRows = (
      await this.db.query<{ count: number }>(
        `SELECT count(*)::int FROM users u ${whereSql}`,
        args,
      )
    ).rows;
    const total = countRows[0]?.count ?? 0;

    const limitIdx = args.length + 1;
    const { rows } = await this.db.query<{
      id: string;
      name: string;
      email: string;
      is_platform_admin: boolean;
      email_verified_at: string | null;
      locked_until: string | null;
      failed_login_attempts: number;
    }>(
      `
      SELECT u.id, u.name, u.email, u.is_platform_admin, u.email_verified_at, u.locked_until, u.failed_login_attempts
      FROM users u
      ${whereSql}
      ORDER BY u.is_platform_admin DESC, u.created_at DESC, u.name ASC
      LIMIT $${limitIdx} OFFSET $${limitIdx + 1}
    `,
      [...args, query.limit, (query.page - 1) * query.limit],
    );

    const userIds = rows.map((r) => r.id);
    const membershipsByUser = new Map<string, PlatformUserMembership[]>();
    if (userIds.length > 0) {
      const mRes = await this.db.query<{
        user_id: string;
        tenant_id: string;
        tenant_name: string;
        role_name: string;
      }>(
        `
        SELECT m.user_id, t.id AS tenant_id, t.name AS tenant_name, ro.name AS role_name
        FROM memberships m
        JOIN tenants t ON t.id = m.tenant_id
        JOIN roles ro ON ro.id = m.role_id
        WHERE m.user_id = ANY($1::uuid[])
        ORDER BY t.name ASC
      `,
        [userIds],
      );
      for (const m of mRes.rows) {
        const list = membershipsByUser.get(m.user_id) ?? [];
        list.push({
          tenantId: m.tenant_id,
          tenantName: m.tenant_name,
          roleName: m.role_name,
        });
        membershipsByUser.set(m.user_id, list);
      }
    }

    const data: PlatformUserItem[] = rows.map((r) => ({
      id: r.id,
      name: r.name,
      email: r.email,
      isPlatformAdmin: r.is_platform_admin,
      emailVerifiedAt: isoUtc(r.email_verified_at),
      lockedUntil: isoUtc(r.locked_until),
      failedLoginAttempts: r.failed_login_attempts,
      memberships: membershipsByUser.get(r.id) ?? [],
    }));

    return {
      data,
      meta: paginationMeta(query.page, query.limit, total),
    };
  }

  async unlockUser(userId: string): Promise<boolean> {
    const { rows } = await this.db.query<{ id: string }>(
      `
      UPDATE users
      SET failed_login_attempts = 0, locked_until = NULL, updated_at = $1
      WHERE id = $2
      RETURNING id
    `,
      [new Date(), userId],
    );
    return rows.length > 0;
  }
}

/** Como en Go: un UPDATE sin filas es un error interno (el servicio ya comprobó que existe). */
function updatedOrFail(rows: TenantDetailRow[]): PlatformTenantDetail {
  const row = rows[0];
  if (row === undefined) throw new Error('UPDATE tenants sin filas');
  return toDetail(row);
}
