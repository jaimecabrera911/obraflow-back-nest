import '../config/load-env.js';
import pg from 'pg';
import { seedFieldRoles } from '../auth/field-roles.js';
import { SYSTEM_ROLES } from '../auth/permissions.js';
import { hashPassword } from '../crypto/argon2.js';
import { withTransaction } from '../database/transaction.js';

/**
 * Equivalente a cmd/create-platform-admin/main.go (CreatePlatformAdmin).
 * Crea o actualiza el usuario admin de plataforma y, si no tiene membresías, crea su tenant "Plataforma ObraFlow".
 */
export async function createPlatformAdmin(
  pool: pg.Pool,
  email: string,
  password: string,
): Promise<{ userId: string; email: string }> {
  const normalized = email.trim().toLowerCase();
  if (normalized === '' || password === '') {
    throw new Error(
      'PLATFORM_ADMIN_EMAIL and PLATFORM_ADMIN_PASSWORD environment variables are required',
    );
  }

  const passwordHash = await hashPassword(password);
  const now = new Date();

  const existing = await pool.query<{
    id: string;
    email_verified_at: string | null;
  }>('SELECT id, email_verified_at FROM users WHERE email = $1', [normalized]);

  let userId: string;
  if (existing.rows.length === 0) {
    const inserted = await pool.query<{ id: string }>(
      `
			INSERT INTO users (email, name, password_hash, is_platform_admin, email_verified_at)
			VALUES ($1, 'Platform Admin', $2, true, $3)
			RETURNING id
		`,
      [normalized, passwordHash, now],
    );
    userId = inserted.rows[0].id;
  } else {
    userId = existing.rows[0].id;
    const verified = existing.rows[0].email_verified_at ?? now;
    await pool.query(
      `
			UPDATE users
			SET is_platform_admin = true, password_hash = $1, email_verified_at = $2, updated_at = $3
			WHERE id = $4
		`,
      [passwordHash, verified, now, userId],
    );
  }

  const memberships = await pool.query<{ exists: boolean }>(
    'SELECT EXISTS (SELECT 1 FROM memberships WHERE user_id = $1) AS exists',
    [userId],
  );

  if (!memberships.rows[0].exists) {
    await withTransaction(pool, async (tx) => {
      const tenant = await tx.query<{ id: string }>(
        "INSERT INTO tenants (name, status) VALUES ('Plataforma ObraFlow', 'active') RETURNING id",
      );
      const tenantId = tenant.rows[0].id;

      await tx.query(
        `
			INSERT INTO branches (tenant_id, name, code, is_default, status)
			VALUES ($1, 'Casa Matriz', 'MATRIZ', true, 'active')
		`,
        [tenantId],
      );

      let ownerRoleId = '';
      for (const sysRole of SYSTEM_ROLES) {
        const role = await tx.query<{ id: string }>(
          'INSERT INTO roles (tenant_id, name, is_system) VALUES ($1, $2, true) RETURNING id',
          [tenantId, sysRole.name],
        );
        const roleId = role.rows[0].id;
        if (sysRole.permissions.length > 0) {
          await tx.query(
            `
					INSERT INTO role_permissions (role_id, permission_key)
					SELECT $1, unnest($2::text[])
				`,
            [roleId, sysRole.permissions],
          );
        }
        if (sysRole.name === 'owner') ownerRoleId = roleId;
      }

      await seedFieldRoles((sql, params) => tx.query(sql, params), tenantId);

      await tx.query(
        'INSERT INTO memberships (tenant_id, user_id, role_id) VALUES ($1, $2, $3)',
        [tenantId, userId, ownerRoleId],
      );
      await tx.query('UPDATE users SET last_tenant_id = $1 WHERE id = $2', [
        tenantId,
        userId,
      ]);
    });
  }

  return { userId, email: normalized };
}

async function main(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    process.stderr.write('DATABASE_URL is required\n');
    process.exitCode = 1;
    return;
  }

  const pool = new pg.Pool({ connectionString: databaseUrl });
  try {
    try {
      await pool.query('SELECT 1');
    } catch (err) {
      process.stderr.write(
        `Failed to connect to database: ${(err as Error).message}\n`,
      );
      process.exitCode = 1;
      return;
    }

    try {
      const admin = await createPlatformAdmin(
        pool,
        process.env.PLATFORM_ADMIN_EMAIL ?? '',
        process.env.PLATFORM_ADMIN_PASSWORD ?? '',
      );
      process.stdout.write(
        `Platform admin ready: ${admin.email} (${admin.userId})\n`,
      );
    } catch (err) {
      process.stderr.write(
        `Failed to create platform admin: ${(err as Error).message}\n`,
      );
      process.exitCode = 1;
    }
  } finally {
    await pool.end();
  }
}

await main();
