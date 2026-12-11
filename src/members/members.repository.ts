import { Injectable } from '@nestjs/common';
import {
  isoUtc,
  paginationMeta,
  type PaginationMeta,
  escapeLike,
} from '../common/http/helpers.js';
import { DatabaseService } from '../database/database.service.js';
import type { ListMembersQuery } from './members.schemas.js';

export interface RoleRef {
  id: string;
  name: string;
}

export interface MemberItem {
  userId: string;
  name: string;
  email: string;
  role: RoleRef;
  joinedAt: string;
}

export interface MemberDetail {
  userId: string;
  name: string;
  email: string;
  roleId: string;
  roleName: string;
  isSystemRole: boolean;
  joinedAt: string;
}

export interface ListMembersResult {
  data: MemberItem[];
  meta: PaginationMeta;
}

interface MemberItemRow {
  user_id: string;
  user_name: string;
  email: string;
  role_id: string;
  role_name: string;
  created_at: string;
}

const toMemberItem = (row: MemberItemRow): MemberItem => ({
  userId: row.user_id,
  name: row.user_name,
  email: row.email,
  role: { id: row.role_id, name: row.role_name },
  joinedAt: isoUtc(row.created_at),
});

/**
 * Equivalente a members.PGRepository. Los alias de columna (user_id, role_id...) evitan que
 * pg pise columnas con el mismo nombre (u.id y ro.id); el SQL es el del Go.
 */
@Injectable()
export class MembersRepository {
  constructor(private readonly db: DatabaseService) {}

  async findMembers(
    tenantId: string,
    query: ListMembersQuery,
  ): Promise<ListMembersResult> {
    const offset = (query.page - 1) * query.limit;
    let total: number;
    let rows: MemberItemRow[];

    if (query.search !== '') {
      const term = `%${escapeLike(query.search)}%`;
      total =
        (
          await this.db.query<{ total: number }>(
            `
          SELECT count(*)::int AS total
          FROM memberships m
          INNER JOIN users u ON u.id = m.user_id
          WHERE m.tenant_id = $1 AND (u.name ILIKE $2 OR u.email ILIKE $2)
        `,
            [tenantId, term],
          )
        ).rows[0]?.total ?? 0;

      rows = (
        await this.db.query<MemberItemRow>(
          `
          SELECT u.id AS user_id, u.name AS user_name, u.email, ro.id AS role_id, ro.name AS role_name, m.created_at
          FROM memberships m
          INNER JOIN users u ON u.id = m.user_id
          INNER JOIN roles ro ON ro.id = m.role_id
          WHERE m.tenant_id = $1 AND (u.name ILIKE $2 OR u.email ILIKE $2)
          ORDER BY m.created_at, u.name
          LIMIT $3 OFFSET $4
        `,
          [tenantId, term, query.limit, offset],
        )
      ).rows;
    } else {
      total =
        (
          await this.db.query<{ total: number }>(
            'SELECT count(*)::int AS total FROM memberships WHERE tenant_id = $1',
            [tenantId],
          )
        ).rows[0]?.total ?? 0;

      rows = (
        await this.db.query<MemberItemRow>(
          `
          SELECT u.id AS user_id, u.name AS user_name, u.email, ro.id AS role_id, ro.name AS role_name, m.created_at
          FROM memberships m
          INNER JOIN users u ON u.id = m.user_id
          INNER JOIN roles ro ON ro.id = m.role_id
          WHERE m.tenant_id = $1
          ORDER BY m.created_at, u.name
          LIMIT $2 OFFSET $3
        `,
          [tenantId, query.limit, offset],
        )
      ).rows;
    }

    return {
      data: rows.map(toMemberItem),
      meta: paginationMeta(query.page, query.limit, total),
    };
  }

  async findMember(
    tenantId: string,
    userId: string,
  ): Promise<MemberDetail | null> {
    const row = (
      await this.db.query<{
        user_id: string;
        name: string;
        email: string;
        role_id: string;
        role_name: string;
        is_system: boolean;
        created_at: string;
      }>(
        `
        SELECT u.id AS user_id, u.name, u.email, ro.id AS role_id, ro.name AS role_name, ro.is_system, m.created_at
        FROM memberships m
        INNER JOIN users u ON u.id = m.user_id
        INNER JOIN roles ro ON ro.id = m.role_id
        WHERE m.tenant_id = $1 AND m.user_id = $2
      `,
        [tenantId, userId],
      )
    ).rows[0];
    if (!row) return null;
    return {
      userId: row.user_id,
      name: row.name,
      email: row.email,
      roleId: row.role_id,
      roleName: row.role_name,
      isSystemRole: row.is_system,
      joinedAt: isoUtc(row.created_at),
    };
  }

  async findRole(tenantId: string, roleId: string): Promise<RoleRef | null> {
    const row = (
      await this.db.query<{ id: string; name: string }>(
        'SELECT id, name FROM roles WHERE tenant_id = $1 AND id = $2',
        [tenantId, roleId],
      )
    ).rows[0];
    return row ? { id: row.id, name: row.name } : null;
  }

  updateMemberRole(
    tenantId: string,
    userId: string,
    newRoleId: string,
  ): Promise<MemberItem> {
    return this.db.transaction(async (tx) => {
      await tx.query(
        `
        UPDATE memberships SET role_id = $1, updated_at = $2
        WHERE tenant_id = $3 AND user_id = $4
      `,
        [newRoleId, new Date(), tenantId, userId],
      );

      const row = (
        await tx.query<MemberItemRow>(
          `
          SELECT u.id AS user_id, u.name AS user_name, u.email, ro.id AS role_id, ro.name AS role_name, m.created_at
          FROM memberships m
          INNER JOIN users u ON u.id = m.user_id
          INNER JOIN roles ro ON ro.id = m.role_id
          WHERE m.tenant_id = $1 AND m.user_id = $2
        `,
          [tenantId, userId],
        )
      ).rows[0];
      if (!row) throw new Error('members: el miembro actualizado no existe');
      return toMemberItem(row);
    });
  }

  async deleteMember(tenantId: string, userId: string): Promise<void> {
    await this.db.query(
      'DELETE FROM memberships WHERE tenant_id = $1 AND user_id = $2',
      [tenantId, userId],
    );
  }
}
