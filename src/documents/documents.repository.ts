import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service.js';
import type { BudgetRow, DesignRow, TenantProfileRow } from './documents.types.js';

/** Consultas de solo lectura, siempre acotadas por tenant. */
@Injectable()
export class DocumentsRepository {
  constructor(private readonly db: DatabaseService) {}

  async tenantProfile(tenantId: string): Promise<TenantProfileRow | null> {
    const { rows } = await this.db.query<TenantProfileRow>(
      `SELECT name, legal_name, tax_id, phone, email, website, address, city, department, tagline,
              brand_color, document_footer, logo_data, logo_content_type
       FROM tenants WHERE id = $1`,
      [tenantId],
    );
    return rows[0] ?? null;
  }

  async budget(tenantId: string, id: string): Promise<BudgetRow | null> {
    const { rows } = await this.db.query<BudgetRow>(
      `SELECT id, client_name, title, version, status, tax_scheme, admin_percentage, contingency_percentage,
              utility_percentage, vat_percentage, seller_name, chapters, signature, created_at
       FROM budgets WHERE id = $1 AND tenant_id = $2`,
      [id, tenantId],
    );
    return rows[0] ?? null;
  }

  async design(tenantId: string, id: string): Promise<DesignRow | null> {
    const { rows } = await this.db.query<DesignRow>(
      `SELECT id, project_name, client_name, client_address, active_version_id, versions
       FROM design_projects WHERE id = $1 AND tenant_id = $2`,
      [id, tenantId],
    );
    return rows[0] ?? null;
  }

  async imagePhoto(tenantId: string, designId: string, photoId: string): Promise<{ contentType: string; data: Buffer } | null> {
    const { rows } = await this.db.query<{ content_type: string; image_data: Buffer }>(
      `SELECT content_type, image_data FROM design_photos
       WHERE id = $1 AND design_id = $2 AND tenant_id = $3 AND content_type LIKE 'image/%'`,
      [photoId, designId, tenantId],
    );
    return rows[0] ? { contentType: rows[0].content_type, data: rows[0].image_data } : null;
  }
}
