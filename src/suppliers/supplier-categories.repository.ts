import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service.js';
import type {
  SaveSupplierCategoryInput,
  SupplierCategoryRow,
} from './supplier-categories.types.js';

type Row = {
  id: string;
  code: string;
  name: string;
  sort_order: number;
  is_active: boolean;
  supplier_count: number;
};

const SELECT = `c.id, c.code, c.name, c.sort_order, c.is_active,
  (SELECT COUNT(*) FROM suppliers s WHERE s.category_id = c.id) AS supplier_count`;

const toCategory = (r: Row): SupplierCategoryRow => ({
  id: r.id,
  code: r.code,
  name: r.name,
  sortOrder: r.sort_order,
  isActive: r.is_active,
  supplierCount: Number(r.supplier_count),
});

/** Todo el SQL va filtrado por tenant_id. */
@Injectable()
export class SupplierCategoriesRepository {
  constructor(private readonly db: DatabaseService) {}

  async list(tenantId: string): Promise<SupplierCategoryRow[]> {
    const { rows } = await this.db.query<Row>(
      `SELECT ${SELECT} FROM supplier_categories c WHERE c.tenant_id = $1 ORDER BY c.sort_order, lower(c.name)`,
      [tenantId],
    );
    return rows.map(toCategory);
  }

  async get(tenantId: string, id: string): Promise<SupplierCategoryRow | null> {
    const { rows } = await this.db.query<Row>(
      `SELECT ${SELECT} FROM supplier_categories c WHERE c.id = $1 AND c.tenant_id = $2`,
      [id, tenantId],
    );
    return rows[0] ? toCategory(rows[0]) : null;
  }

  async getByCode(
    tenantId: string,
    code: string,
  ): Promise<SupplierCategoryRow | null> {
    const { rows } = await this.db.query<Row>(
      `SELECT ${SELECT} FROM supplier_categories c WHERE c.code = $1 AND c.tenant_id = $2`,
      [code, tenantId],
    );
    return rows[0] ? toCategory(rows[0]) : null;
  }

  async insertDefaults(
    tenantId: string,
    defaults: readonly { code: string; name: string }[],
  ): Promise<void> {
    for (const [i, d] of defaults.entries()) {
      await this.db.query(
        `INSERT INTO supplier_categories (tenant_id, code, name, sort_order) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`,
        [tenantId, d.code, d.name, i + 1],
      );
    }
  }

  async create(
    tenantId: string,
    code: string,
    input: SaveSupplierCategoryInput,
  ): Promise<SupplierCategoryRow> {
    const id = randomUUID();
    await this.db.query(
      `INSERT INTO supplier_categories (id, tenant_id, code, name, sort_order, is_active)
       VALUES ($1, $2, $3, $4, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM supplier_categories WHERE tenant_id = $2), $5)`,
      [id, tenantId, code, input.name, input.isActive],
    );
    return (await this.get(tenantId, id)) as SupplierCategoryRow;
  }

  async update(
    tenantId: string,
    id: string,
    input: SaveSupplierCategoryInput,
  ): Promise<SupplierCategoryRow | null> {
    const result = await this.db.query(
      `UPDATE supplier_categories SET name = $1, is_active = $2, updated_at = now() WHERE id = $3 AND tenant_id = $4`,
      [input.name, input.isActive, id, tenantId],
    );
    return (result.rowCount ?? 0) > 0 ? this.get(tenantId, id) : null;
  }

  async delete(tenantId: string, id: string): Promise<boolean> {
    const result = await this.db.query(
      `DELETE FROM supplier_categories WHERE id = $1 AND tenant_id = $2`,
      [id, tenantId],
    );
    return (result.rowCount ?? 0) > 0;
  }
}
