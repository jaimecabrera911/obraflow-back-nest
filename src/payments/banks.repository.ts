import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service.js';
import type { BankRow, SaveBankInput } from './banks.types.js';

interface Row {
  id: string;
  name: string;
  sort_order: number;
  is_active: boolean;
}

const SELECT = 'id, name, sort_order, is_active';

const toBank = (row: Row): BankRow => ({
  id: row.id,
  name: row.name,
  sortOrder: row.sort_order,
  isActive: row.is_active,
});

/** Todo el SQL va filtrado por tenant_id. */
@Injectable()
export class BanksRepository {
  constructor(private readonly db: DatabaseService) {}

  async list(tenantId: string): Promise<BankRow[]> {
    const { rows } = await this.db.query<Row>(
      `SELECT ${SELECT} FROM banks WHERE tenant_id = $1 ORDER BY is_active DESC, sort_order, lower(name)`,
      [tenantId],
    );
    return rows.map(toBank);
  }

  async get(tenantId: string, id: string): Promise<BankRow | null> {
    const { rows } = await this.db.query<Row>(
      `SELECT ${SELECT} FROM banks WHERE id = $1 AND tenant_id = $2`,
      [id, tenantId],
    );
    return rows[0] ? toBank(rows[0]) : null;
  }

  async insertDefaults(tenantId: string, names: readonly string[]): Promise<void> {
    for (const [index, name] of names.entries()) {
      await this.db.query(
        `INSERT INTO banks (tenant_id, name, sort_order) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
        [tenantId, name, index + 1],
      );
    }
  }

  async create(tenantId: string, input: SaveBankInput): Promise<BankRow> {
    const id = randomUUID();
    await this.db.query(
      `INSERT INTO banks (id, tenant_id, name, is_active, sort_order)
       VALUES ($1, $2, $3, $4, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM banks WHERE tenant_id = $2))`,
      [id, tenantId, input.name, input.isActive],
    );
    return (await this.get(tenantId, id)) as BankRow;
  }

  async update(tenantId: string, id: string, input: SaveBankInput): Promise<BankRow | null> {
    const result = await this.db.query(
      `UPDATE banks SET name = $1, is_active = $2, updated_at = now() WHERE id = $3 AND tenant_id = $4`,
      [input.name, input.isActive, id, tenantId],
    );
    return (result.rowCount ?? 0) > 0 ? this.get(tenantId, id) : null;
  }

  async paymentCount(tenantId: string, bankId: string): Promise<number> {
    const { rows } = await this.db.query<{ count: string }>(
      'SELECT COUNT(*) AS count FROM project_payments WHERE tenant_id = $1 AND bank_id = $2',
      [tenantId, bankId],
    );
    return Number(rows[0]?.count ?? 0);
  }

  async accountCount(tenantId: string, bankId: string): Promise<number> {
    const { rows } = await this.db.query<{ count: string }>(
      'SELECT COUNT(*) AS count FROM bank_accounts WHERE tenant_id = $1 AND bank_id = $2',
      [tenantId, bankId],
    );
    return Number(rows[0]?.count ?? 0);
  }

  async delete(tenantId: string, id: string): Promise<boolean> {
    const result = await this.db.query(
      'DELETE FROM banks WHERE id = $1 AND tenant_id = $2',
      [id, tenantId],
    );
    return (result.rowCount ?? 0) > 0;
  }
}
