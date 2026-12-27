import { Injectable } from '@nestjs/common';
import { ApiError } from '../common/http/api-error.js';
import { isUniqueViolation, isoUtc } from '../common/http/helpers.js';
import { DatabaseService } from '../database/database.service.js';
import { seedFieldRoles } from './field-roles.js';
import { SYSTEM_ROLES } from './permissions.js';
import type {
  MailRecipient,
  MembershipInfo,
  RefreshRecord,
  RegisterRecord,
  ResendRecord,
  RotateRefreshResult,
  UserAuthRecord,
  UserProfileRecord,
  ExtendedProfileRecord,
} from './auth.types.js';
import type { UpdateExtendedProfileBody } from './auth.schemas.js';

const VERIFICATION_TYPE = 'email_verification';
const PASSWORD_RESET_TYPE = 'password_reset';
const RESEND_COOLDOWN_MS = 5 * 60_000;
const RESEND_HOURLY_LIMIT = 3;
const MAX_FAILED_ATTEMPTS = 5;
const LOCK_DURATION_MS = 15 * 60_000;

type UserRow = {
  id: string;
  email: string | null;
  name: string;
  password_hash: string;
  email_verified_at: string | null;
  failed_login_attempts: number;
  locked_until: string | null;
  last_tenant_id: string | null;
  activo?: boolean;
};

type ProfileRow = {
  id: string;
  name: string;
  email: string | null;
  is_platform_admin: boolean;
};

type MembershipRow = {
  tenant_id: string;
  tenant_name: string;
  tenant_status: string;
  role_id: string;
  role_name: string;
};

type OneTimeTokenRow = {
  id: string;
  user_id: string;
  expires_at: string;
  used_at: string | null;
};

type MailUserRow = {
  id: string;
  name: string;
  email: string;
  email_verified_at: string | null;
};

/** Fecha de BD (timestamptz crudo) a Date, con la precisión de milisegundos de JS. */
const parseTs = (raw: string): Date => new Date(isoUtc(raw));
const parseTsOrNull = (raw: string | null): Date | null =>
  raw === null ? null : parseTs(raw);

/** SQL idéntico a internal/auth/repository.go. Las transacciones de Go son `db.transaction`. */
@Injectable()
export class AuthRepository {
  constructor(private readonly db: DatabaseService) {}

  async register(
    input: RegisterRecord,
  ): Promise<{ userId: string; tenantId: string }> {
    return this.db.transaction(async (tx) => {
      const tenantId = (
        await tx.query<{ id: string }>(
          `INSERT INTO tenants (name) VALUES ($1) RETURNING id`,
          [input.tenantName],
        )
      ).rows[0].id;

      await tx.query(
        `INSERT INTO branches (tenant_id, name, code, is_default, status) VALUES ($1, 'Casa Matriz', 'MATRIZ', true, 'active')`,
        [tenantId],
      );

      let ownerRoleId = '';
      for (const sysRole of SYSTEM_ROLES) {
        const roleId = (
          await tx.query<{ id: string }>(
            `INSERT INTO roles (tenant_id, name, is_system) VALUES ($1, $2, true) RETURNING id`,
            [tenantId, sysRole.name],
          )
        ).rows[0].id;
        if (sysRole.permissions.length > 0) {
          await tx.query(
            `INSERT INTO role_permissions (role_id, permission_key) SELECT $1, unnest($2::text[])`,
            [roleId, sysRole.permissions],
          );
        }
        if (sysRole.name === 'owner') ownerRoleId = roleId;
      }

      await seedFieldRoles((sql, params) => tx.query(sql, params), tenantId);

      let userId: string;
      try {
        userId = (
          await tx.query<{ id: string }>(
            `INSERT INTO users (email, name, password_hash, last_tenant_id) VALUES ($1, $2, $3, $4) RETURNING id`,
            [input.email, input.name, input.passwordHash, tenantId],
          )
        ).rows[0].id;
      } catch (err) {
        if (isUniqueViolation(err)) {
          throw new ApiError(409, 'CONFLICT', 'El email ya está registrado');
        }
        throw err;
      }

      await tx.query(
        `INSERT INTO memberships (tenant_id, user_id, role_id) VALUES ($1, $2, $3)`,
        [tenantId, userId, ownerRoleId],
      );

      await tx.query(
        `INSERT INTO one_time_tokens (user_id, type, token_hash, expires_at) VALUES ($1, $2, $3, $4)`,
        [
          userId,
          VERIFICATION_TYPE,
          input.tokenHash,
          input.tokenExpiresAt.toISOString(),
        ],
      );

      return { userId, tenantId };
    });
  }

  async verifyEmail(tokenHash: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const token =
        (
          await tx.query<OneTimeTokenRow>(
            `
			SELECT id, user_id, expires_at, used_at
			FROM one_time_tokens
			WHERE token_hash = $1 AND type = $2
			FOR UPDATE
		`,
            [tokenHash, VERIFICATION_TYPE],
          )
        ).rows[0] ?? null;
      if (token === null || token.used_at !== null) {
        throw new ApiError(400, 'TOKEN_INVALID', 'El enlace no es válido');
      }

      const now = new Date();
      if (parseTs(token.expires_at).getTime() <= now.getTime()) {
        throw new ApiError(
          400,
          'TOKEN_EXPIRED',
          'El enlace ha caducado; pide uno nuevo',
        );
      }

      await tx.query(`UPDATE one_time_tokens SET used_at = $1 WHERE id = $2`, [
        now.toISOString(),
        token.id,
      ]);
      await tx.query(`UPDATE users SET email_verified_at = $1 WHERE id = $2`, [
        now.toISOString(),
        token.user_id,
      ]);
    });
  }

  async replaceVerificationToken(
    input: ResendRecord,
  ): Promise<MailRecipient | null> {
    return this.db.transaction(async (tx) => {
      const user =
        (
          await tx.query<MailUserRow>(
            `
			SELECT id, name, email, email_verified_at
			FROM users
			WHERE email = $1
			FOR UPDATE
		`,
            [input.email],
          )
        ).rows[0] ?? null;
      if (user === null || user.email_verified_at !== null) return null;

      const now = new Date();
      const { rows } = await tx.query<{ created_at: string }>(
        `
			SELECT created_at
			FROM one_time_tokens
			WHERE user_id = $1 AND type = $2 AND created_at >= $3
			ORDER BY created_at DESC
			LIMIT $4
		`,
        [
          user.id,
          VERIFICATION_TYPE,
          new Date(now.getTime() - 60 * 60_000).toISOString(),
          RESEND_HOURLY_LIMIT,
        ],
      );
      const recent = rows.map((row) => parseTs(row.created_at));

      if (recent.length >= RESEND_HOURLY_LIMIT) {
        throw new ApiError(
          429,
          'RATE_LIMITED',
          'Demasiados reenvíos; intenta en una hora',
        );
      }
      if (
        recent.length > 0 &&
        now.getTime() - recent[0].getTime() < RESEND_COOLDOWN_MS
      ) {
        throw new ApiError(
          429,
          'RATE_LIMITED',
          'Espera unos minutos antes de pedir otro correo',
        );
      }

      await tx.query(
        `
			UPDATE one_time_tokens SET used_at = $1
			WHERE user_id = $2 AND type = $3 AND used_at IS NULL
		`,
        [now.toISOString(), user.id, VERIFICATION_TYPE],
      );

      await tx.query(
        `
			INSERT INTO one_time_tokens (user_id, type, token_hash, expires_at)
			VALUES ($1, $2, $3, $4)
		`,
        [
          user.id,
          VERIFICATION_TYPE,
          input.tokenHash,
          input.tokenExpiresAt.toISOString(),
        ],
      );

      return { name: user.name, email: user.email };
    });
  }

  async findUserById(userId: string): Promise<UserProfileRecord | null> {
    const row =
      (
        await this.db.query<ProfileRow>(
          `
			SELECT id, name, email, is_platform_admin
			FROM users WHERE id = $1
		`,
          [userId],
        )
      ).rows[0] ?? null;
    return row === null ? null : toProfile(row);
  }

  async findByEmail(identifier: string): Promise<UserAuthRecord | null> {
    const row =
      (
        await this.db.query<UserRow>(
          `
			SELECT id, email, name, password_hash, email_verified_at, failed_login_attempts, locked_until, last_tenant_id, activo
			FROM users
			WHERE email = $1 OR numero_documento = $1 OR telefono = $1
			LIMIT 1
		`,
          [identifier],
        )
      ).rows[0] ?? null;
    if (row === null) return null;
    return {
      id: row.id,
      email: row.email,
      name: row.name,
      passwordHash: row.password_hash,
      emailVerifiedAt: parseTsOrNull(row.email_verified_at),
      failedLoginAttempts: row.failed_login_attempts,
      lockedUntil: parseTsOrNull(row.locked_until),
      lastTenantId: row.last_tenant_id,
      activo: row.activo ?? true,
    };
  }

  async membershipsOf(userId: string): Promise<MembershipInfo[]> {
    // Alias de columnas: t.id/r.id y t.name/r.name colisionan en el objeto de fila de node-pg.
    const { rows } = await this.db.query<MembershipRow>(
      `
			SELECT t.id AS tenant_id, t.name AS tenant_name, t.status AS tenant_status, r.id AS role_id, r.name AS role_name
			FROM memberships m
			INNER JOIN tenants t ON t.id = m.tenant_id
			INNER JOIN roles r ON r.id = m.role_id
			WHERE m.user_id = $1
			ORDER BY m.created_at
		`,
      [userId],
    );
    return rows.map((row) => ({
      tenantId: row.tenant_id,
      tenantName: row.tenant_name,
      tenantStatus: row.tenant_status,
      roleId: row.role_id,
      roleName: row.role_name,
    }));
  }

  async permissionsOf(roleId: string): Promise<string[]> {
    const { rows } = await this.db.query<{ permission_key: string }>(
      `SELECT rp.permission_key FROM role_permissions rp
       JOIN roles r ON r.id = rp.role_id AND r.active WHERE rp.role_id = $1`,
      [roleId],
    );
    return rows.map((row) => row.permission_key);
  }

  async recordFailedLogin(userId: string): Promise<void> {
    await this.db.query(
      `
			UPDATE users
			SET failed_login_attempts = CASE WHEN failed_login_attempts + 1 >= $1 THEN 0 ELSE failed_login_attempts + 1 END,
			    locked_until = CASE WHEN failed_login_attempts + 1 >= $1 THEN now() + ($2 * interval '1 millisecond') ELSE locked_until END
			WHERE id = $3
		`,
      [MAX_FAILED_ATTEMPTS, LOCK_DURATION_MS, userId],
    );
  }

  async recordSuccessfulLogin(userId: string, tenantId: string): Promise<void> {
    await this.db.query(
      `
			UPDATE users
			SET failed_login_attempts = 0, locked_until = NULL, last_tenant_id = $1, updated_at = $2
			WHERE id = $3
		`,
      [tenantId, new Date().toISOString(), userId],
    );
  }

  async createRefreshToken(input: RefreshRecord): Promise<void> {
    await this.db.query(
      `
			INSERT INTO refresh_tokens (user_id, tenant_id, family_id, token_hash, expires_at)
			VALUES ($1, $2, $3, $4, $5)
		`,
      [
        input.userId,
        input.tenantId,
        input.familyId,
        input.tokenHash,
        input.expiresAt.toISOString(),
      ],
    );
  }

  /**
   * Rotación con detección de reuso. El reuso revoca la familia y DEVUELVE "invalid" (no lanza),
   * para que la transacción haga COMMIT de la revocación.
   */
  async rotateRefreshToken(
    tokenHash: string,
    newTokenHash: string,
    newExpiresAt: Date,
  ): Promise<RotateRefreshResult> {
    return this.db.transaction(async (tx): Promise<RotateRefreshResult> => {
      const token =
        (
          await tx.query<{
            id: string;
            user_id: string;
            tenant_id: string | null;
            family_id: string;
            expires_at: string;
            revoked_at: string | null;
          }>(
            `
			SELECT id, user_id, tenant_id, family_id, expires_at, revoked_at
			FROM refresh_tokens
			WHERE token_hash = $1
			FOR UPDATE
		`,
            [tokenHash],
          )
        ).rows[0] ?? null;
      if (token === null) return { status: 'invalid' };

      const now = new Date();
      if (token.revoked_at !== null) {
        await tx.query(
          `
			UPDATE refresh_tokens SET revoked_at = $1
			WHERE family_id = $2 AND revoked_at IS NULL
		`,
          [now.toISOString(), token.family_id],
        );
        return { status: 'invalid' };
      }

      if (parseTs(token.expires_at).getTime() <= now.getTime()) {
        return { status: 'expired' };
      }

      const user =
        (
          await tx.query<{ email_verified_at: string | null }>(
            `SELECT email_verified_at FROM users WHERE id = $1`,
            [token.user_id],
          )
        ).rows[0] ?? null;
      if (
        user === null ||
        user.email_verified_at === null ||
        token.tenant_id === null
      ) {
        return { status: 'invalid' };
      }

      const membership =
        (
          await tx.query<{ status: string }>(
            `
			SELECT t.status
			FROM memberships m
			INNER JOIN tenants t ON t.id = m.tenant_id
			WHERE m.user_id = $1 AND m.tenant_id = $2
		`,
            [token.user_id, token.tenant_id],
          )
        ).rows[0] ?? null;
      if (membership === null) return { status: 'not_member' };
      if (membership.status !== 'active') return { status: 'tenant_suspended' };

      const newId = (
        await tx.query<{ id: string }>(
          `
			INSERT INTO refresh_tokens (user_id, tenant_id, family_id, token_hash, expires_at)
			VALUES ($1, $2, $3, $4, $5)
			RETURNING id
		`,
          [
            token.user_id,
            token.tenant_id,
            token.family_id,
            newTokenHash,
            newExpiresAt.toISOString(),
          ],
        )
      ).rows[0].id;

      await tx.query(
        `
			UPDATE refresh_tokens SET revoked_at = $1, replaced_by_id = $2 WHERE id = $3
		`,
        [now.toISOString(), newId, token.id],
      );

      return {
        status: 'rotated',
        userId: token.user_id,
        tenantId: token.tenant_id,
        familyId: token.family_id,
      };
    });
  }

  async revokeFamilyByTokenHash(tokenHash: string): Promise<void> {
    const row =
      (
        await this.db.query<{ family_id: string }>(
          `SELECT family_id FROM refresh_tokens WHERE token_hash = $1`,
          [tokenHash],
        )
      ).rows[0] ?? null;
    if (row === null) return;
    await this.db.query(
      `
			UPDATE refresh_tokens SET revoked_at = $1
			WHERE family_id = $2 AND revoked_at IS NULL
		`,
      [new Date().toISOString(), row.family_id],
    );
  }

  async switchTenant(
    userId: string,
    oldFamilyId: string,
    newFamilyId: string,
    targetTenantId: string,
    newTokenHash: string,
    newExpiresAt: Date,
  ): Promise<void> {
    await this.db.transaction(async (tx) => {
      const now = new Date().toISOString();
      await tx.query(
        `
			UPDATE refresh_tokens SET revoked_at = $1
			WHERE family_id = $2 AND revoked_at IS NULL
		`,
        [now, oldFamilyId],
      );

      await tx.query(
        `
			UPDATE users SET last_tenant_id = $1, updated_at = $2 WHERE id = $3
		`,
        [targetTenantId, now, userId],
      );

      await tx.query(
        `
			INSERT INTO refresh_tokens (user_id, tenant_id, family_id, token_hash, expires_at)
			VALUES ($1, $2, $3, $4, $5)
		`,
        [
          userId,
          targetTenantId,
          newFamilyId,
          newTokenHash,
          newExpiresAt.toISOString(),
        ],
      );
    });
  }

  async createPasswordResetToken(
    email: string,
    tokenHash: string,
    expiresAt: Date,
  ): Promise<MailRecipient | null> {
    return this.db.transaction(async (tx) => {
      const user =
        (
          await tx.query<MailUserRow>(
            `
			SELECT id, name, email, email_verified_at
			FROM users WHERE email = $1 FOR UPDATE
		`,
            [email],
          )
        ).rows[0] ?? null;
      if (user === null || user.email_verified_at === null) return null;

      const now = new Date().toISOString();
      await tx.query(
        `
			UPDATE one_time_tokens SET used_at = $1
			WHERE user_id = $2 AND type = $3 AND used_at IS NULL
		`,
        [now, user.id, PASSWORD_RESET_TYPE],
      );

      await tx.query(
        `
			INSERT INTO one_time_tokens (user_id, type, token_hash, expires_at)
			VALUES ($1, $2, $3, $4)
		`,
        [user.id, PASSWORD_RESET_TYPE, tokenHash, expiresAt.toISOString()],
      );

      return { name: user.name, email: user.email };
    });
  }

  async resetPassword(
    tokenHash: string,
    newPasswordHash: string,
    matchesCurrent: (currentHash: string) => Promise<boolean>,
  ): Promise<void> {
    await this.db.transaction(async (tx) => {
      const token =
        (
          await tx.query<OneTimeTokenRow>(
            `
			SELECT id, user_id, expires_at, used_at
			FROM one_time_tokens
			WHERE token_hash = $1 AND type = $2
			FOR UPDATE
		`,
            [tokenHash, PASSWORD_RESET_TYPE],
          )
        ).rows[0] ?? null;
      if (token === null || token.used_at !== null) {
        throw new ApiError(400, 'TOKEN_INVALID', 'El enlace no es válido');
      }

      const now = new Date();
      if (parseTs(token.expires_at).getTime() <= now.getTime()) {
        throw new ApiError(
          400,
          'TOKEN_EXPIRED',
          'El enlace ha caducado; pide uno nuevo',
        );
      }

      const current =
        (
          await tx.query<{ password_hash: string }>(
            `SELECT password_hash FROM users WHERE id = $1 FOR UPDATE`,
            [token.user_id],
          )
        ).rows[0] ?? null;
      if (current === null) {
        throw new ApiError(400, 'TOKEN_INVALID', 'El enlace no es válido');
      }

      if (await matchesCurrent(current.password_hash)) {
        throw new ApiError(
          400,
          'VALIDATION_ERROR',
          'La nueva contraseña no puede ser igual a la actual',
        );
      }

      const nowIso = now.toISOString();
      await tx.query(
        `
			UPDATE users
			SET password_hash = $1, failed_login_attempts = 0, locked_until = NULL, updated_at = $2
			WHERE id = $3
		`,
        [newPasswordHash, nowIso, token.user_id],
      );

      await tx.query(`UPDATE one_time_tokens SET used_at = $1 WHERE id = $2`, [
        nowIso,
        token.id,
      ]);

      await tx.query(
        `
			UPDATE refresh_tokens SET revoked_at = $1
			WHERE user_id = $2 AND revoked_at IS NULL
		`,
        [nowIso, token.user_id],
      );
    });
  }

  async updateProfile(
    userId: string,
    name: string,
  ): Promise<UserProfileRecord> {
    const row =
      (
        await this.db.query<ProfileRow>(
          `
			UPDATE users SET name = $1, updated_at = $2
			WHERE id = $3
			RETURNING id, name, email, is_platform_admin
		`,
          [name, new Date().toISOString(), userId],
        )
      ).rows[0] ?? null;
    if (row === null) {
      throw new ApiError(401, 'TOKEN_INVALID', 'La sesión no es válida');
    }
    return toProfile(row);
  }

  async findExtendedProfileById(
    userId: string,
  ): Promise<ExtendedProfileRecord | null> {
    const row = (
      await this.db.query<{
        id: string;
        name: string;
        email: string | null;
        is_platform_admin: boolean;
        primer_nombre: string | null;
        segundo_nombre: string | null;
        primer_apellido: string | null;
        segundo_apellido: string | null;
        tipo_documento: string | null;
        numero_documento: string | null;
        razon_social: string | null;
        telefono: string | null;
        matricula_profesional: string | null;
        especialidad: string | null;
        departamento_id: string | null;
        ciudad_id: string | null;
        direccion: string | null;
        firma_url: string | null;
      }>(
        `
        SELECT id, name, email, is_platform_admin,
               primer_nombre, segundo_nombre, primer_apellido, segundo_apellido,
               tipo_documento, numero_documento, razon_social, telefono,
               matricula_profesional, especialidad, departamento_id, ciudad_id,
               direccion, firma_url
        FROM users WHERE id = $1
      `,
        [userId],
      )
    ).rows[0];
    if (!row) return null;
    return {
      id: row.id,
      name: row.name,
      email: row.email,
      isPlatformAdmin: row.is_platform_admin,
      primerNombre: row.primer_nombre,
      segundoNombre: row.segundo_nombre,
      primerApellido: row.primer_apellido,
      segundoApellido: row.segundo_apellido,
      tipoDocumento: row.tipo_documento,
      numeroDocumento: row.numero_documento,
      razonSocial: row.razon_social,
      telefono: row.telefono,
      matriculaProfesional: row.matricula_profesional,
      especialidad: row.especialidad,
      departamentoId: row.departamento_id,
      ciudadId: row.ciudad_id,
      direccion: row.direccion,
      firmaUrl: row.firma_url,
    };
  }

  async updateExtendedProfile(
    userId: string,
    body: UpdateExtendedProfileBody,
    fullName: string,
  ): Promise<ExtendedProfileRecord> {
    try {
      await this.db.query(
        `
        UPDATE users SET
          name = $1,
          primer_nombre = $2,
          segundo_nombre = $3,
          primer_apellido = $4,
          segundo_apellido = $5,
          tipo_documento = $6,
          numero_documento = $7,
          razon_social = $8,
          telefono = $9,
          matricula_profesional = $10,
          especialidad = $11,
          departamento_id = $12,
          ciudad_id = $13,
          direccion = $14,
          firma_url = $15,
          updated_at = $16
        WHERE id = $17
      `,
        [
          fullName,
          body.primerNombre,
          body.segundoNombre,
          body.primerApellido,
          body.segundoApellido,
          body.tipoDocumento,
          body.numeroDocumento,
          body.razonSocial,
          body.telefono,
          body.matriculaProfesional,
          body.especialidad,
          body.departamentoId,
          body.ciudadId,
          body.direccion,
          body.firmaUrl,
          new Date(),
          userId,
        ],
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
    const updated = await this.findExtendedProfileById(userId);
    if (!updated) throw new ApiError(401, 'TOKEN_INVALID', 'La sesión no es válida');
    return updated;
  }

  async changePassword(input: {
    userId: string;
    currentSessionId: string;
    newPasswordHash: string;
    verifyCurrent: (currentHash: string) => Promise<boolean>;
    matchesCurrent: (currentHash: string) => Promise<boolean>;
  }): Promise<void> {
    await this.db.transaction(async (tx) => {
      const current =
        (
          await tx.query<{ password_hash: string }>(
            `SELECT password_hash FROM users WHERE id = $1 FOR UPDATE`,
            [input.userId],
          )
        ).rows[0] ?? null;
      if (current === null) {
        throw new ApiError(401, 'TOKEN_INVALID', 'La sesión no es válida');
      }

      if (!(await input.verifyCurrent(current.password_hash))) {
        throw new ApiError(
          400,
          'VALIDATION_ERROR',
          'La contraseña actual es incorrecta',
        );
      }

      if (await input.matchesCurrent(current.password_hash)) {
        throw new ApiError(
          400,
          'VALIDATION_ERROR',
          'La nueva contraseña debe ser diferente a la actual',
        );
      }

      const now = new Date().toISOString();
      await tx.query(
        `UPDATE users SET password_hash = $1, updated_at = $2 WHERE id = $3`,
        [input.newPasswordHash, now, input.userId],
      );

      await tx.query(
        `
			UPDATE refresh_tokens SET revoked_at = $1
			WHERE user_id = $2 AND family_id <> $3 AND revoked_at IS NULL
		`,
        [now, input.userId, input.currentSessionId],
      );
    });
  }
}

function toProfile(row: ProfileRow): UserProfileRecord {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    isPlatformAdmin: row.is_platform_admin,
  };
}
