import { roleInactiveError } from '../roles/role-inactive.js';
import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { ApiError } from '../common/http/api-error.js';
import { isUniqueViolation, isoUtc } from '../common/http/helpers.js';
import { hashPassword } from '../crypto/argon2.js';
import { createOpaqueToken } from '../crypto/tokens.js';
import { DatabaseService } from '../database/database.service.js';
import type { DbTx } from '../database/transaction.js';
import type { AcceptInvitationBodyInput } from './invitations.schemas.js';
import type {
  AcceptRepoResult,
  InvitationResponse,
  PendingInvitationItem,
  AssignableRole,
  RoleRef,
} from './invitations.types.js';

/** TTL de la sesión creada al aceptar (refreshTTL de Go). */
const REFRESH_TTL_MS = 30 * 24 * 60 * 60_000;

type RoleRow = { id: string; name: string };
type InvitationInsertRow = {
  id: string;
  email: string;
  role_id: string;
  expires_at: string;
};
type PendingRow = {
  id: string;
  email: string;
  role_id: string;
  role_name: string;
  inviter_id: string;
  inviter_name: string;
  inviter_email: string;
  expires_at: string;
  created_at: string;
};
type InvitationLockRow = {
  id: string;
  tenant_id: string;
  email: string;
  role_id: string;
  area: string | null;
  expires_at: string;
  accepted_at: string | null;
};
type TenantStateRow = {
  name: string;
  status: string;
  suspended_at: string | null;
};

/** Primera fila de una consulta que siempre devuelve una (INSERT ... RETURNING, EXISTS). */
function one<T>(rows: T[]): T {
  const row = rows[0];
  if (row === undefined) throw new Error('la consulta no devolvió filas');
  return row;
}

const invalidToken = () =>
  new ApiError(400, 'TOKEN_INVALID', 'El enlace no es válido');

/** SQL de internal/invitations/invitations.go (PGRepository). */
@Injectable()
export class InvitationsRepository {
  constructor(private readonly db: DatabaseService) {}

  async findRoleInTenant(
    roleId: string,
    tenantId: string,
  ): Promise<AssignableRole | null> {
    const { rows } = await this.db.query<RoleRow & { active: boolean }>(
      'SELECT id, name, active FROM roles WHERE id = $1 AND tenant_id = $2',
      [roleId, tenantId],
    );
    return rows[0] ?? null;
  }

  /** Nombre del tenant, o null si no existe. */
  async findTenantName(tenantId: string): Promise<string | null> {
    const { rows } = await this.db.query<{ name: string }>(
      'SELECT name FROM tenants WHERE id = $1',
      [tenantId],
    );
    return rows[0]?.name ?? null;
  }

  async isMemberOfTenantByEmail(
    email: string,
    tenantId: string,
  ): Promise<boolean> {
    const { rows } = await this.db.query<{ exists: boolean }>(
      `
			SELECT EXISTS (
				SELECT 1 FROM memberships m
				INNER JOIN users u ON u.id = m.user_id
				WHERE m.tenant_id = $1 AND u.email = $2
			)
		`,
      [tenantId, email],
    );
    return one(rows).exists;
  }

  async hasActivePendingInvitation(
    email: string,
    tenantId: string,
  ): Promise<boolean> {
    const { rows } = await this.db.query<{ exists: boolean }>(
      `
			SELECT EXISTS (
				SELECT 1 FROM invitations
				WHERE tenant_id = $1 AND email = $2 AND accepted_at IS NULL AND expires_at > $3
			)
		`,
      [tenantId, email, new Date()],
    );
    return one(rows).exists;
  }

  /**
   * Borra las caducadas del mismo email y crea la nueva, en una transacción.
   * Índice único parcial (tenant_id, email) WHERE accepted_at IS NULL -> 409 INVITATION_PENDING.
   */
  createInvitation(
    tenantId: string,
    email: string,
    roleId: string,
    tokenHash: string,
    invitedByUserId: string,
    expiresAt: Date,
    area: string | null = null,
  ): Promise<InvitationResponse> {
    return this.db.transaction(async (tx) => {
      await tx.query(
        `
			DELETE FROM invitations
			WHERE tenant_id = $1 AND email = $2 AND accepted_at IS NULL AND expires_at <= $3
		`,
        [tenantId, email, new Date()],
      );

      try {
        const { rows } = await tx.query<InvitationInsertRow>(
          `
			INSERT INTO invitations (tenant_id, email, role_id, token_hash, invited_by_user_id, expires_at, area)
			VALUES ($1, $2, $3, $4, $5, $6, $7)
			RETURNING id, email, role_id, expires_at
		`,
          [tenantId, email, roleId, tokenHash, invitedByUserId, expiresAt, area],
        );
        const row = one(rows);
        return {
          id: row.id,
          email: row.email,
          roleId: row.role_id,
          expiresAt: isoUtc(row.expires_at),
        };
      } catch (err) {
        if (isUniqueViolation(err)) {
          throw new ApiError(
            409,
            'INVITATION_PENDING',
            'Ya existe una invitación pendiente para este email',
          );
        }
        throw err;
      }
    });
  }

  async listPendingInvitations(
    tenantId: string,
  ): Promise<PendingInvitationItem[]> {
    // Alias de columnas: en Go cada Scan es posicional; aquí pg usa el nombre de columna,
    // y id/name/email se repiten entre tablas.
    const { rows } = await this.db.query<PendingRow>(
      `
			SELECT i.id, i.email, ro.id AS role_id, ro.name AS role_name,
				u.id AS inviter_id, u.name AS inviter_name, u.email AS inviter_email,
				i.expires_at, i.created_at
			FROM invitations i
			INNER JOIN roles ro ON ro.id = i.role_id
			INNER JOIN users u ON u.id = i.invited_by_user_id
			WHERE i.tenant_id = $1 AND i.accepted_at IS NULL AND i.expires_at > $2
			ORDER BY i.created_at DESC
		`,
      [tenantId, new Date()],
    );
    return rows.map((row) => ({
      id: row.id,
      email: row.email,
      role: { id: row.role_id, name: row.role_name },
      invitedBy: {
        id: row.inviter_id,
        name: row.inviter_name,
        email: row.inviter_email,
      },
      expiresAt: isoUtc(row.expires_at),
      createdAt: isoUtc(row.created_at),
    }));
  }

  async deleteInvitation(id: string, tenantId: string): Promise<boolean> {
    const { rowCount } = await this.db.query(
      'DELETE FROM invitations WHERE id = $1 AND tenant_id = $2',
      [id, tenantId],
    );
    return (rowCount ?? 0) > 0;
  }

  /**
   * Aceptación atómica: bloquea el token (FOR UPDATE), valida, y crea la cuenta o la membresía.
   * Los errores de negocio son ApiError (mismos códigos que Go).
   */
  acceptInvitation(
    tokenHash: string,
    name: string | null | undefined,
    password: string | null | undefined,
    profile?: Partial<AcceptInvitationBodyInput>,
  ): Promise<AcceptRepoResult> {
    return this.db.transaction(async (tx) => {
      const { rows } = await tx.query<InvitationLockRow>(
        `
			SELECT id, tenant_id, email, role_id, area, expires_at, accepted_at
			FROM invitations WHERE token_hash = $1 FOR UPDATE
		`,
        [tokenHash],
      );
      const inv = rows[0] ?? null;
      if (inv === null || inv.accepted_at !== null) throw invalidToken();

      const now = new Date();
      if (new Date(isoUtc(inv.expires_at)).getTime() <= now.getTime()) {
        throw new ApiError(
          400,
          'TOKEN_EXPIRED',
          'El enlace ha caducado; solicita una nueva invitación',
        );
      }

      const tenant = (
        await tx.query<TenantStateRow>(
          'SELECT name, status, suspended_at FROM tenants WHERE id = $1',
          [inv.tenant_id],
        )
      ).rows[0];
      if (tenant === undefined) throw invalidToken();
      if (tenant.status !== 'active' || tenant.suspended_at !== null) {
        throw new ApiError(
          403,
          'TENANT_SUSPENDED',
          'El tenant está suspendido',
        );
      }

      const role = (
        await tx.query<{ name: string; active: boolean }>(
          'SELECT name, active FROM roles WHERE id = $1 AND tenant_id = $2',
          [inv.role_id, inv.tenant_id],
        )
      ).rows[0];
      if (role === undefined) throw invalidToken();
      // La invitación sigue pendiente: se puede aceptar al reactivar el rol.
      if (role.active === false) throw roleInactiveError();

      const existing = (
        await tx.query<{ id: string }>(
          'SELECT id FROM users WHERE email = $1 FOR UPDATE',
          [inv.email],
        )
      ).rows[0];

      if (existing === undefined) {
        return this.acceptForNewUser(
          tx,
          inv,
          tenant.name,
          role.name,
          now,
          name,
          password,
          profile,
        );
      }
      return this.acceptForExistingUser(tx, inv, tenant.name, existing.id, now);
    });
  }

  /** Email sin cuenta: crea usuario verificado, membresía, sesión y consume la invitación. */
  private async acceptForNewUser(
    tx: DbTx,
    inv: InvitationLockRow,
    tenantName: string,
    roleName: string,
    now: Date,
    name: string | null | undefined,
    password: string | null | undefined,
    profile?: Partial<AcceptInvitationBodyInput>,
  ): Promise<AcceptRepoResult> {
    if (
      typeof name !== 'string' ||
      name.trim() === '' ||
      typeof password !== 'string' ||
      password === ''
    ) {
      throw new ApiError(
        400,
        'VALIDATION_ERROR',
        'El nombre y la contraseña son requeridos para crear tu cuenta',
      );
    }
    const passwordHash = await hashPassword(password);

    let created: { id: string };
    try {
      created = one(
        (
          await tx.query<{ id: string }>(
            `
			INSERT INTO users (
        name, email, password_hash, email_verified_at, last_tenant_id,
        primer_nombre, segundo_nombre, primer_apellido, segundo_apellido,
        tipo_documento, numero_documento, razon_social, telefono,
        matricula_profesional, especialidad, departamento_id, ciudad_id,
        direccion, firma_url
      )
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)
			RETURNING id
		`,
            [
              name.trim(),
              inv.email,
              passwordHash,
              now,
              inv.tenant_id,
              profile?.primerNombre ?? null,
              profile?.segundoNombre ?? null,
              profile?.primerApellido ?? null,
              profile?.segundoApellido ?? null,
              profile?.tipoDocumento ?? null,
              profile?.numeroDocumento ?? null,
              profile?.razonSocial ?? null,
              profile?.telefono ?? null,
              profile?.matriculaProfesional ?? null,
              profile?.especialidad ?? null,
              profile?.departamentoId ?? null,
              profile?.ciudadId ?? null,
              profile?.direccion ?? null,
              profile?.firmaUrl ?? null,
            ],
          )
        ).rows,
      );
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ApiError(
          409,
          'CONFLICT',
          'Ya existe un usuario con ese documento o teléfono',
        );
      }
      throw err;
    }

    await tx.query(
      `
			INSERT INTO memberships (tenant_id, user_id, role_id, area)
			VALUES ($1, $2, $3, $4)
			ON CONFLICT (tenant_id, user_id) DO NOTHING
		`,
      [inv.tenant_id, created.id, inv.role_id, inv.area],
    );

    await tx.query('UPDATE invitations SET accepted_at = $1 WHERE id = $2', [
      now,
      inv.id,
    ]);

    const familyId = randomUUID();
    const refresh = createOpaqueToken();
    await tx.query(
      `
			INSERT INTO refresh_tokens (user_id, tenant_id, family_id, token_hash, expires_at)
			VALUES ($1, $2, $3, $4, $5)
		`,
      [
        created.id,
        inv.tenant_id,
        familyId,
        refresh.hash,
        new Date(now.getTime() + REFRESH_TTL_MS),
      ],
    );

    const perms = await tx.query<{ permission_key: string }>(
      'SELECT permission_key FROM role_permissions WHERE role_id = $1',
      [inv.role_id],
    );

    return {
      branch: 'created',
      userId: created.id,
      tenantId: inv.tenant_id,
      tenantName,
      roleId: inv.role_id,
      roleName,
      permissions: perms.rows.map((p) => p.permission_key),
      familyId,
      refreshToken: refresh.token,
    };
  }

  /** Email con cuenta: solo membresía (sin tocar contraseña ni tenant activo). */
  private async acceptForExistingUser(
    tx: DbTx,
    inv: InvitationLockRow,
    tenantName: string,
    userId: string,
    now: Date,
  ): Promise<AcceptRepoResult> {
    await tx.query(
      `
			INSERT INTO memberships (tenant_id, user_id, role_id)
			VALUES ($1, $2, $3)
			ON CONFLICT (tenant_id, user_id) DO NOTHING
		`,
      [inv.tenant_id, userId, inv.role_id],
    );

    await tx.query('UPDATE invitations SET accepted_at = $1 WHERE id = $2', [
      now,
      inv.id,
    ]);

    return {
      branch: 'existing',
      tenantId: inv.tenant_id,
      tenantName,
    };
  }
}
