import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service.js';
import type { DbTx } from '../database/transaction.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface QuoteBranch {
  id: string;
  tenantId: string;
  companyName: string;
  branchName: string;
}

@Injectable()
export class PublicQuoteRepository {
  constructor(private readonly db: DatabaseService) {}

  /**
   * Identificador del enlace: el ID de la sucursal o, si es único entre todas las empresas activas, su código.
   * Los códigos solo son únicos por empresa; uno repetido no resuelve a nadie.
   */
  async findBranch(identifier: string): Promise<QuoteBranch | null> {
    const column = UUID.test(identifier) ? 'b.id' : 'b.code';
    const { rows } = await this.db.query<{ id: string; tenant_id: string; company_name: string; branch_name: string }>(
      `SELECT b.id, b.tenant_id, COALESCE(NULLIF(t.legal_name, ''), t.name) AS company_name, b.name AS branch_name
       FROM branches b JOIN tenants t ON t.id = b.tenant_id AND t.status = 'active'
       WHERE ${column} = $1 AND b.status = 'active' LIMIT 2`,
      [identifier],
    );
    if (rows.length !== 1) return null;
    const row = rows[0];
    return { id: row.id, tenantId: row.tenant_id, companyName: row.company_name, branchName: row.branch_name };
  }

  async cityName(cityId: string): Promise<string | null> {
    const { rows } = await this.db.query<{ name: string }>('SELECT name FROM cities WHERE id = $1', [cityId]);
    return rows[0]?.name ?? null;
  }

  /** Serializa las solicitudes del mismo teléfono y sucursal; la segunda ve lo que creó la primera. */
  transaction<T>(tenantId: string, branchId: string, phone: string, fn: (tx: DbTx) => Promise<T>): Promise<T> {
    return this.db.transaction(async (tx) => {
      await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`quote:${tenantId}:${branchId}:${phone}`]);
      return fn(tx);
    });
  }

  /** `phone` son los últimos 10 dígitos: con o sin indicativo del país es el mismo número. */
  async hasRecentWebDeal(tx: DbTx, tenantId: string, branchId: string, phone: string): Promise<boolean> {
    const { rows } = await tx.query(
      `SELECT 1 FROM crm_deals d JOIN crm_clients c ON c.id = d.client_id AND c.tenant_id = d.tenant_id
       WHERE d.tenant_id = $1 AND d.branch_id = $2 AND d.origin = 'web' AND d.created_at > now() - interval '24 hours'
         AND right(regexp_replace(COALESCE(c.phone, ''), '[^0-9]', '', 'g'), 10) = $3
       LIMIT 1`,
      [tenantId, branchId, phone],
    );
    return rows.length > 0;
  }

  async markWebOrigin(tx: DbTx, tenantId: string, dealId: string): Promise<void> {
    await tx.query(`UPDATE crm_deals SET origin = 'web' WHERE id = $1 AND tenant_id = $2`, [dealId, tenantId]);
  }
}
