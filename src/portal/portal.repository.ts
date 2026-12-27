import { Injectable, Optional } from '@nestjs/common';
import { isoUtc } from '../common/http/helpers.js';
import { DatabaseService } from '../database/database.service.js';
import { FileStore, type StoredFileRow } from '../storage/file-store.service.js';
import { PORTAL_LINK_DAYS } from './portal.tokens.js';
import type { PortalBudgetRow } from './portal.view.js';

export type PortalTarget = 'budget' | 'project';

export interface PortalLink {
  /** Enlace de presupuesto creado por quien tenía payments.view: muestra el saldo cuando ya hay obra. */
  includeBalance?: boolean;
  tenantId: string;
  companyName: string;
  budgetId: string | null;
  projectId: string | null;
}

export interface PortalProjectRow {
  id: string;
  name: string;
  address: string;
  status: string;
  client_name: string;
  budget_id: string | null;
  progress_pct: number;
}

export interface PortalChangeOrderRow {
  id: string;
  title: string;
  description: string;
  sale_amount: number;
  status: string;
  approved_at: string | null;
}

export interface PortalDailyLog {
  id: string;
  date: string;
  weather: string;
  notes: string;
  photos: { id: string; caption: string }[];
}

export interface SignatureEvidence {
  signerName: string;
  signerIdNumber: string;
  signaturePng: string;
  ip: string;
  userAgent: string;
}

const PROJECT_SELECT = `SELECT p.id, p.name, p.address, p.status, p.client_name, p.budget_id,
    COALESCE((SELECT ROUND(AVG(COALESCE(
      (SELECT AVG(c.progress_pct) FROM project_schedule_tasks c WHERE c.parent_id = t.id AND c.tenant_id = t.tenant_id),
      t.progress_pct)))::int
      FROM project_schedule_tasks t WHERE t.project_id = p.id AND t.tenant_id = p.tenant_id AND t.parent_id IS NULL), 0) AS progress_pct
  FROM projects p WHERE p.tenant_id = $1`;

@Injectable()
export class PortalRepository {
  constructor(
    private readonly db: DatabaseService,
    @Optional() private readonly files?: FileStore,
  ) {}

  /** Revoca el enlace vigente del destino y crea el nuevo. Devuelve null si el destino no es del tenant. */
  async createLink(
    tenantId: string,
    target: PortalTarget,
    targetId: string,
    tokenHash: string,
    userId: string,
    includeBalance = false,
  ): Promise<{ expiresAt: string } | null> {
    const table = target === 'budget' ? 'budgets' : 'projects';
    const column = target === 'budget' ? 'budget_id' : 'project_id';
    return this.db.transaction(async (tx) => {
      const found = await tx.query(`SELECT id FROM ${table} WHERE id = $1 AND tenant_id = $2 FOR UPDATE`, [
        targetId,
        tenantId,
      ]);
      if (found.rows.length === 0) return null;
      await tx.query(
        `UPDATE portal_links SET revoked_at = now() WHERE tenant_id = $1 AND ${column} = $2 AND revoked_at IS NULL`,
        [tenantId, targetId],
      );
      const { rows } = await tx.query<{ expires_at: string }>(
        `INSERT INTO portal_links (tenant_id, ${column}, token_hash, expires_at, created_by, include_balance)
         VALUES ($1, $2, $3, now() + make_interval(days => $4), $5, $6) RETURNING expires_at`,
        [tenantId, targetId, tokenHash, PORTAL_LINK_DAYS, userId, includeBalance],
      );
      return { expiresAt: isoUtc(rows[0].expires_at) };
    });
  }

  async revokeLinks(tenantId: string, target: PortalTarget, targetId: string): Promise<void> {
    const column = target === 'budget' ? 'budget_id' : 'project_id';
    await this.db.query(
      `UPDATE portal_links SET revoked_at = now() WHERE tenant_id = $1 AND ${column} = $2 AND revoked_at IS NULL`,
      [tenantId, targetId],
    );
  }

  async findActiveLink(tokenHash: string): Promise<PortalLink | null> {
    const { rows } = await this.db.query<{
      tenant_id: string;
      company_name: string;
      budget_id: string | null;
      project_id: string | null;
      include_balance: boolean;
    }>(
      `SELECT l.tenant_id, COALESCE(NULLIF(t.legal_name, ''), t.name) AS company_name, l.budget_id, l.project_id, l.include_balance
       FROM portal_links l JOIN tenants t ON t.id = l.tenant_id AND t.status = 'active'
       WHERE l.token_hash = $1 AND l.revoked_at IS NULL AND l.expires_at > now()`,
      [tokenHash],
    );
    const row = rows[0];
    return row
      ? { tenantId: row.tenant_id, companyName: row.company_name, budgetId: row.budget_id, projectId: row.project_id, includeBalance: row.include_balance }
      : null;
  }

  async findBudget(tenantId: string, budgetId: string): Promise<PortalBudgetRow | null> {
    const { rows } = await this.db.query<PortalBudgetRow>(
      `SELECT id, code, proposal_code, title, client_name, status, tax_scheme, admin_percentage, contingency_percentage,
              utility_percentage, vat_percentage, chapters, payment_agreements, signature, changes_requested_at
       FROM budgets WHERE id = $1 AND tenant_id = $2`,
      [budgetId, tenantId],
    );
    return rows[0] ?? null;
  }

  /** true solo la primera vez que se abre. */
  async markOpened(tenantId: string, budgetId: string): Promise<boolean> {
    const { rowCount } = await this.db.query(
      'UPDATE budgets SET opened_at = now() WHERE id = $1 AND tenant_id = $2 AND opened_at IS NULL',
      [budgetId, tenantId],
    );
    return (rowCount ?? 0) > 0;
  }

  async findProject(tenantId: string, by: { projectId: string } | { budgetId: string }): Promise<PortalProjectRow | null> {
    const [clause, value] = 'projectId' in by ? ['p.id', by.projectId] : ['p.budget_id', by.budgetId];
    const { rows } = await this.db.query<PortalProjectRow>(`${PROJECT_SELECT} AND ${clause} = $2`, [tenantId, value]);
    return rows[0] ?? null;
  }

  async listChangeOrders(tenantId: string, projectId: string): Promise<PortalChangeOrderRow[]> {
    const { rows } = await this.db.query<PortalChangeOrderRow>(
      `SELECT id, title, description, sale_amount, status, approved_at FROM project_change_orders
       WHERE tenant_id = $1 AND project_id = $2 AND status IN ('pending_signature', 'approved')
       ORDER BY created_at DESC`,
      [tenantId, projectId],
    );
    return rows;
  }

  async listVisibleLogs(tenantId: string, projectId: string): Promise<PortalDailyLog[]> {
    const logs = await this.db.query<{ id: string; date: string; weather: string; notes: string }>(
      `SELECT id, to_char(log_date, 'YYYY-MM-DD') AS date, weather, notes FROM project_daily_logs
       WHERE tenant_id = $1 AND project_id = $2 AND visible_to_client = true
       ORDER BY log_date DESC, created_at DESC`,
      [tenantId, projectId],
    );
    if (logs.rows.length === 0) return [];
    const photos = await this.db.query<{ id: string; log_id: string; caption: string }>(
      `SELECT id, log_id, caption FROM project_daily_log_photos
       WHERE tenant_id = $1 AND log_id = ANY($2::uuid[]) ORDER BY created_at ASC`,
      [tenantId, logs.rows.map((log) => log.id)],
    );
    return logs.rows.map((log) => ({
      ...log,
      photos: photos.rows.filter((p) => p.log_id === log.id).map((p) => ({ id: p.id, caption: p.caption })),
    }));
  }

  async findVisiblePhoto(tenantId: string, projectId: string, photoId: string) {
    const { rows } = await this.db.query<StoredFileRow>(
      `SELECT p.content_type, p.image_data, p.storage_key
       FROM project_daily_log_photos p
       JOIN project_daily_logs l ON l.id = p.log_id AND l.tenant_id = p.tenant_id
       WHERE p.id = $1 AND l.project_id = $2 AND l.tenant_id = $3 AND l.visible_to_client = true`,
      [photoId, projectId, tenantId],
    );
    const row = rows[0];
    if (this.files) return this.files.resolve(row);
    return row?.image_data ? { contentType: row.content_type, data: row.image_data } : null;
  }

  /** Firma atómica: solo una propuesta enviada y sin firma. Devuelve false si ya no está en ese estado. */
  async signProposal(tenantId: string, budgetId: string, evidence: SignatureEvidence): Promise<boolean> {
    const signature = {
      signer_name: evidence.signerName,
      signer_id_number: evidence.signerIdNumber,
      signature_png_base64: evidence.signaturePng,
      signed_at: new Date().toISOString(),
      terms_accepted: true,
      ip: evidence.ip,
      user_agent: evidence.userAgent,
      source: 'client_portal',
    };
    const { rowCount } = await this.db.query(
      `UPDATE budgets SET status = 'approved', signature = $3::jsonb, updated_at = now()
       WHERE id = $1 AND tenant_id = $2 AND status = 'sent' AND signature IS NULL`,
      [budgetId, tenantId, JSON.stringify(signature)],
    );
    return (rowCount ?? 0) > 0;
  }

  async signChangeOrder(
    tenantId: string,
    projectId: string,
    changeOrderId: string,
    evidence: SignatureEvidence,
  ): Promise<'signed' | 'not_pending' | 'not_found'> {
    const { rowCount } = await this.db.query(
      `UPDATE project_change_orders
       SET status = 'approved', approved_at = now(), client_signature = $4, signer_name = $5, signer_id_number = $6,
           signer_ip = $7, signer_user_agent = $8, updated_at = now()
       WHERE id = $1 AND project_id = $2 AND tenant_id = $3 AND status = 'pending_signature'`,
      [
        changeOrderId,
        projectId,
        tenantId,
        evidence.signaturePng,
        evidence.signerName,
        evidence.signerIdNumber,
        evidence.ip,
        evidence.userAgent,
      ],
    );
    if (rowCount) return 'signed';
    return this.notPendingOrMissing(tenantId, projectId, changeOrderId);
  }

  /** Un borrador no existe para el cliente. */
  private async notPendingOrMissing(
    tenantId: string,
    projectId: string,
    changeOrderId: string,
  ): Promise<'not_pending' | 'not_found'> {
    const { rows } = await this.db.query(
      "SELECT 1 FROM project_change_orders WHERE id = $1 AND project_id = $2 AND tenant_id = $3 AND status <> 'draft'",
      [changeOrderId, projectId, tenantId],
    );
    return rows.length > 0 ? 'not_pending' : 'not_found';
  }

  async rejectChangeOrder(
    tenantId: string,
    projectId: string,
    changeOrderId: string,
    name: string,
    comment: string,
  ): Promise<'rejected' | 'not_pending' | 'not_found'> {
    const { rowCount } = await this.db.query(
      `UPDATE project_change_orders
       SET status = 'rejected', rejection_comment = $4, rejected_by_name = $5, updated_at = now()
       WHERE id = $1 AND project_id = $2 AND tenant_id = $3 AND status = 'pending_signature'`,
      [changeOrderId, projectId, tenantId, comment, name],
    );
    if (rowCount) return 'rejected';
    return this.notPendingOrMissing(tenantId, projectId, changeOrderId);
  }

  /** Solo una propuesta enviada y sin firma admite pedir cambios. */
  async requestChanges(tenantId: string, budgetId: string, name: string, comment: string): Promise<boolean> {
    const { rowCount } = await this.db.query(
      `UPDATE budgets SET changes_requested_at = now(), change_request_comment = $3, change_requested_by = $4,
         updated_at = now()
       WHERE id = $1 AND tenant_id = $2 AND status = 'sent' AND signature IS NULL`,
      [budgetId, tenantId, comment, name],
    );
    return (rowCount ?? 0) > 0;
  }

  async findCloseout(tenantId: string, projectId: string) {
    const { rows } = await this.db.query<{
      delivered_at: string;
      delivery_notes: string;
      warranty_until: string;
      signer_name: string;
    }>(
      `SELECT delivered_at, delivery_notes, warranty_until, signer_name FROM project_closeouts
       WHERE tenant_id = $1 AND project_id = $2`,
      [tenantId, projectId],
    );
    const row = rows[0];
    return row
      ? {
          deliveredAt: isoUtc(row.delivered_at),
          deliveryNotes: row.delivery_notes,
          warrantyUntil: isoUtc(row.warranty_until),
          signerName: row.signer_name,
        }
      : null;
  }
}
