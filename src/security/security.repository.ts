import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service.js';

/** Estado vivo de la membresía (equivalente a middleware.MembershipSnapshot). */
export interface MembershipSnapshot {
  roleId: string;
  tenantStatus: string;
  emailVerifiedAt: string | null;
  permissions: string[];
}

/** Consultas de seguridad, SQL idéntico al de internal/middleware/auth.go. */
@Injectable()
export class SecurityRepository {
  constructor(private readonly db: DatabaseService) {}

  /** Membresía activa (null si no es miembro). Una fila por permiso del rol. */
  async loadMembership(
    userId: string,
    tenantId: string,
  ): Promise<MembershipSnapshot | null> {
    const { rows } = await this.db.query(
      `
		SELECT m.role_id, t.status, u.email_verified_at, rp.permission_key
		FROM memberships m
		INNER JOIN tenants t ON t.id = m.tenant_id
		INNER JOIN users u ON u.id = m.user_id
		-- Un rol desactivado no aporta permisos; la membresía y el rol se conservan.
		LEFT JOIN role_permissions rp ON rp.role_id = m.role_id
			AND EXISTS (SELECT 1 FROM roles ro WHERE ro.id = m.role_id AND ro.active)
		WHERE m.user_id = $1 AND m.tenant_id = $2
	`,
      [userId, tenantId],
    );
    if (rows.length === 0) return null;

    return {
      roleId: rows[0].role_id,
      tenantStatus: rows[0].status,
      emailVerifiedAt: rows[0].email_verified_at ?? null,
      permissions: rows.flatMap((row) =>
        row.permission_key ? [row.permission_key as string] : [],
      ),
    };
  }

  /** users.is_platform_admin = true (false si el usuario no existe). */
  async isPlatformAdmin(userId: string): Promise<boolean> {
    const { rows } = await this.db.query(
      'SELECT is_platform_admin FROM users WHERE id = $1',
      [userId],
    );
    return rows[0]?.is_platform_admin === true;
  }
}
