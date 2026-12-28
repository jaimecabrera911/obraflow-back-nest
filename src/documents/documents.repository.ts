import { Injectable } from '@nestjs/common';
import { FileStore } from '../storage/file-store.service.js';
import { DatabaseService } from '../database/database.service.js';
import type { BudgetRow, CloseoutCertificateRow, DeliveryActRow, DesignRow, TenantProfileRow } from './documents.types.js';

/** Consultas de solo lectura, siempre acotadas por tenant. */
@Injectable()
export class DocumentsRepository {
  constructor(
    private readonly db: DatabaseService,
    private readonly files: FileStore,
  ) {}

  async tenantProfile(tenantId: string): Promise<TenantProfileRow | null> {
    const { rows } = await this.db.query<TenantProfileRow>(
      `SELECT name, legal_name, tax_id, phone, email, website, address, city, department, tagline,
              brand_color, document_footer, logo_data AS image_data, logo_key AS storage_key, logo_content_type AS content_type
       FROM tenants WHERE id = $1`,
      [tenantId],
    );
    return rows[0] ?? null;
  }

  tenantLogo(t: TenantProfileRow) {
    return this.files.resolve({ content_type: t.content_type ?? 'image/png', image_data: t.image_data, storage_key: t.storage_key });
  }

  async budget(tenantId: string, id: string): Promise<BudgetRow | null> {
    const { rows } = await this.db.query<BudgetRow>(
      `SELECT id, client_name, title, version, status, tax_scheme, admin_percentage, contingency_percentage,
              utility_percentage, vat_percentage, seller_name, chapters, payment_agreements, signature, created_at
       FROM budgets WHERE id = $1 AND tenant_id = $2`,
      [id, tenantId],
    );
    return rows[0] ?? null;
  }

  async closeoutCertificate(tenantId: string, projectId: string): Promise<CloseoutCertificateRow | null> {
    const { rows } = await this.db.query<CloseoutCertificateRow>(
      `SELECT p.name AS project_name, p.code AS project_code, p.client_name, p.address, c.delivered_at, c.delivery_notes,
              c.warranty_months, c.warranty_until, c.signer_name, c.signer_id_number, c.client_signature
       FROM project_closeouts c
       JOIN projects p ON p.id = c.project_id AND p.tenant_id = c.tenant_id
       WHERE c.tenant_id = $1 AND c.project_id = $2`,
      [tenantId, projectId],
    );
    return rows[0] ?? null;
  }

  /** Solo actas firmadas. */
  async deliveryAct(tenantId: string, projectId: string, actId: string): Promise<DeliveryActRow | null> {
    const { rows } = await this.db.query<DeliveryActRow>(
      `SELECT a.number, a.type, to_char(a.delivery_date, 'YYYY-MM-DD') AS delivery_date, a.warranty_months,
              to_char(a.delivery_date + make_interval(months => a.warranty_months), 'YYYY-MM-DD') AS warranty_until,
              a.delivered_by_name, a.receiver_name, a.receiver_id_number, a.receiver_role, a.items, a.observations,
              to_char(a.remediation_date, 'YYYY-MM-DD') AS remediation_date, a.contractor_signature, a.client_signature,
              p.name AS project_name, p.code AS project_code, p.client_name, p.address,
              ARRAY(SELECT f.file_name FROM unnest(a.attachment_ids) WITH ORDINALITY AS x(id, n)
                    JOIN project_delivery_files f ON f.id = x.id AND f.tenant_id = a.tenant_id ORDER BY x.n) AS attachment_names
       FROM project_delivery_acts a
       JOIN projects p ON p.id = a.project_id AND p.tenant_id = a.tenant_id
       WHERE a.tenant_id = $1 AND a.project_id = $2 AND a.id = $3 AND a.status = 'signed'`,
      [tenantId, projectId, actId],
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
    const { rows } = await this.db.query<{ content_type: string; image_data: Buffer | null; storage_key: string | null }>(
      `SELECT content_type, image_data, storage_key FROM design_photos
       WHERE id = $1 AND design_id = $2 AND tenant_id = $3 AND content_type LIKE 'image/%'`,
      [photoId, designId, tenantId],
    );
    return this.files.resolve(rows[0]);
  }
}
