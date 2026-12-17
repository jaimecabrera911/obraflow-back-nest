import { Injectable, Optional } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { FileStore } from '../storage/file-store.service.js';
import { ApiError } from '../common/http/api-error.js';
import { isoUtc } from '../common/http/helpers.js';
import { DatabaseService } from '../database/database.service.js';

export interface TenantProfile {
  legalName: string | null;
  taxId: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  address: string | null;
  department: string | null;
  city: string | null;
  tagline: string | null;
  brandColor: string | null;
  documentFooter: string | null;
  hasLogo: boolean;
  logoUpdatedAt: string | null;
}

export interface TenantResponse {
  id: string;
  name: string;
  status: string;
  createdAt: string;
  role: string;
  profile: TenantProfile;
}

interface ProfileRow {
  legal_name: string | null;
  tax_id: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  address: string | null;
  department: string | null;
  city: string | null;
  tagline: string | null;
  brand_color: string | null;
  document_footer: string | null;
  has_logo: boolean;
  logo_updated_at: string | null;
}

export const PROFILE_COLUMNS = `legal_name, tax_id, phone, email, website, address, department, city, tagline,
  brand_color, document_footer, (logo_data IS NOT NULL OR logo_key IS NOT NULL) AS has_logo, logo_updated_at`;

export function mapProfile(row: Partial<ProfileRow>): TenantProfile {
  return {
    legalName: row.legal_name ?? null,
    taxId: row.tax_id ?? null,
    phone: row.phone ?? null,
    email: row.email ?? null,
    website: row.website ?? null,
    address: row.address ?? null,
    department: row.department ?? null,
    city: row.city ?? null,
    tagline: row.tagline ?? null,
    brandColor: row.brand_color ?? null,
    documentFooter: row.document_footer ?? null,
    hasLogo: Boolean(row.has_logo),
    logoUpdatedAt: row.logo_updated_at ? isoUtc(row.logo_updated_at) : null,
  };
}

interface TenantWithRoleRow extends Partial<ProfileRow> {
  id: string;
  name: string;
  status: string;
  created_at: string;
  role_name: string | null;
}

interface UpdatedTenantRow extends Partial<ProfileRow> {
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
  constructor(
    private readonly db: DatabaseService,
    @Optional() private readonly files?: FileStore,
  ) {}

  async findTenantWithRole(
    tenantId: string,
    roleId: string,
  ): Promise<TenantResponse> {
    const { rows } = await this.db.query<TenantWithRoleRow>(
      `
      SELECT t.id, t.name, t.status, t.created_at, ro.name AS role_name,
             ${PROFILE_COLUMNS}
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
      profile: mapProfile(row),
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
          RETURNING id, name, status, created_at, ${PROFILE_COLUMNS}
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
        profile: mapProfile(updated),
      };
    });
  }

  /** Actualiza solo las claves presentes (undefined = sin cambio, null = borrar). */
  async updateProfile(tenantId: string, roleId: string, changes: Record<string, string | null | undefined>): Promise<TenantResponse> {
    const COLUMN: Record<string, string> = {
      legalName: 'legal_name', taxId: 'tax_id', phone: 'phone', email: 'email', website: 'website',
      address: 'address', department: 'department', city: 'city', tagline: 'tagline',
      brandColor: 'brand_color', documentFooter: 'document_footer',
    };
    const sets: string[] = [];
    const values: unknown[] = [];
    for (const [key, value] of Object.entries(changes)) {
      if (value === undefined || !COLUMN[key]) continue;
      values.push(value);
      sets.push(`${COLUMN[key]} = $${values.length}`);
    }
    if (sets.length > 0) {
      values.push(tenantId);
      const res = await this.db.query(
        `UPDATE tenants SET ${sets.join(', ')}, updated_at = now() WHERE id = $${values.length} AND status = 'active'`,
        values,
      );
      if (res.rowCount === 0) await this.findTenantWithRole(tenantId, roleId); // lanza 404/403
    }
    return this.findTenantWithRole(tenantId, roleId);
  }

  async setLogo(tenantId: string, roleId: string, contentType: string, data: Buffer): Promise<TenantResponse> {
    const key = this.files ? `${tenantId}/logo/${randomUUID()}` : null;
    if (key) await this.files?.save(key, data, contentType);
    const { rows } = await this.db.query<{ old_key: string | null }>(
      `UPDATE tenants t SET logo_data = $1, logo_key = $2, logo_content_type = $3, logo_updated_at = now(), updated_at = now()
       FROM (SELECT logo_key FROM tenants WHERE id = $4) o
       WHERE t.id = $4 AND t.status = 'active'
       RETURNING o.logo_key AS old_key`,
      [key ? null : data, key, contentType, tenantId],
    );
    await this.files?.remove(rows?.[0]?.old_key);
    return this.findTenantWithRole(tenantId, roleId);
  }

  async clearLogo(tenantId: string, roleId: string): Promise<TenantResponse> {
    const { rows } = await this.db.query<{ old_key: string | null }>(
      `UPDATE tenants t SET logo_data = NULL, logo_key = NULL, logo_content_type = NULL, logo_updated_at = NULL, updated_at = now()
       FROM (SELECT logo_key FROM tenants WHERE id = $1) o
       WHERE t.id = $1 AND t.status = 'active'
       RETURNING o.logo_key AS old_key`,
      [tenantId],
    );
    await this.files?.remove(rows?.[0]?.old_key);
    return this.findTenantWithRole(tenantId, roleId);
  }

  async findLogo(tenantId: string): Promise<{ contentType: string; data: Buffer; updatedAt: string } | null> {
    const { rows } = await this.db.query<{
      content_type: string; image_data: Buffer | null; storage_key: string | null; logo_updated_at: string;
    }>(
      `SELECT logo_content_type AS content_type, logo_data AS image_data, logo_key AS storage_key, logo_updated_at
       FROM tenants WHERE id = $1 AND (logo_data IS NOT NULL OR logo_key IS NOT NULL)`,
      [tenantId],
    );
    const r = rows[0];
    if (!r) return null;
    const file = this.files ? await this.files.resolve(r) : r.image_data ? { contentType: r.content_type, data: r.image_data } : null;
    return file ? { ...file, updatedAt: r.logo_updated_at } : null;
  }
}
