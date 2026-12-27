import { FIELD_ROLES } from './permissions.js';

type Query = (sql: string, params: unknown[]) => Promise<unknown>;

/** Siembra los roles de obra editables de una empresa nueva, dentro de la transacción que la crea. */
export async function seedFieldRoles(query: Query, tenantId: string): Promise<void> {
  for (const role of FIELD_ROLES) {
    await query(
      `WITH created AS (
         INSERT INTO roles (tenant_id, name, description, is_system) VALUES ($1, $2, $3, false) RETURNING id
       )
       INSERT INTO role_permissions (role_id, permission_key) SELECT id, unnest($4::text[]) FROM created`,
      [tenantId, role.name, role.description, role.permissions],
    );
  }
}
