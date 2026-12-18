import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service.js';
import type { SaveTaxRateInput, TaxKind, TaxRate } from './taxes.types.js';

const COLS = `id, name, kind, rate_percent::float8 AS rate_percent, is_active`;

type Row = {
  id: string;
  name: string;
  kind: TaxKind;
  rate_percent: number;
  is_active: boolean;
};

const toTax = (r: Row): TaxRate => ({
  id: r.id,
  name: r.name,
  kind: r.kind,
  ratePercent: r.rate_percent,
  isActive: r.is_active,
});

@Injectable()
export class TaxesRepository {
  constructor(private readonly db: DatabaseService) {}

  async list(tenantId: string): Promise<TaxRate[]> {
    const { rows } = await this.db.query<Row>(
      `SELECT ${COLS} FROM tax_rates WHERE tenant_id = $1 ORDER BY kind, rate_percent DESC, name`,
      [tenantId],
    );
    return rows.map(toTax);
  }

  async create(tenantId: string, input: SaveTaxRateInput): Promise<TaxRate> {
    const { rows } = await this.db.query<Row>(
      `INSERT INTO tax_rates (id, tenant_id, name, kind, rate_percent, is_active)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING ${COLS}`,
      [
        randomUUID(),
        tenantId,
        input.name,
        input.kind,
        input.ratePercent,
        input.isActive,
      ],
    );
    return toTax(rows[0]);
  }

  /** Inserta los impuestos base de Colombia que falten (por nombre). Idempotente. */
  async insertDefaults(
    tenantId: string,
    defaults: readonly SaveTaxRateInput[],
  ): Promise<void> {
    for (const d of defaults) {
      await this.db.query(
        `INSERT INTO tax_rates (id, tenant_id, name, kind, rate_percent, is_active)
         VALUES ($1, $2, $3, $4, $5, true) ON CONFLICT (tenant_id, name) DO NOTHING`,
        [randomUUID(), tenantId, d.name, d.kind, d.ratePercent],
      );
    }
  }

  async update(
    id: string,
    tenantId: string,
    input: SaveTaxRateInput,
  ): Promise<TaxRate | null> {
    const { rows } = await this.db.query<Row>(
      `UPDATE tax_rates SET name = $1, kind = $2, rate_percent = $3, is_active = $4, updated_at = now()
       WHERE id = $5 AND tenant_id = $6 RETURNING ${COLS}`,
      [input.name, input.kind, input.ratePercent, input.isActive, id, tenantId],
    );
    return rows[0] ? toTax(rows[0]) : null;
  }

  async delete(id: string, tenantId: string): Promise<boolean> {
    const r = await this.db.query(
      `DELETE FROM tax_rates WHERE id = $1 AND tenant_id = $2`,
      [id, tenantId],
    );
    return (r.rowCount ?? 0) > 0;
  }
}
