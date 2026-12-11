import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { escapeLike, isoUtc } from '../common/http/helpers.js';
import { DatabaseService } from '../database/database.service.js';
import type { CatalogCategory } from './catalog.schemas.js';
import type {
  CatalogItem,
  CatalogListQuery,
  SaveCatalogItemInput,
} from './catalog.types.js';

const SELECT_COLUMNS = `id, code, name, category, unit, unit_cost, suggested_supplier, notes, created_at, updated_at`;

type CatalogRow = {
  id: string;
  code: string | null;
  name: string;
  category: CatalogCategory;
  unit: string;
  unit_cost: number; // bigint -> number en el core
  suggested_supplier: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
};

function toCatalogItem(row: CatalogRow): CatalogItem {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    category: row.category,
    unit: row.unit,
    unitCost: row.unit_cost,
    suggestedSupplier: row.suggested_supplier,
    notes: row.notes,
    createdAt: isoUtc(row.created_at),
    updatedAt: isoUtc(row.updated_at),
  };
}

/** Equivalente a PGRepository de internal/catalog. Todo el SQL va filtrado por tenant_id. */
@Injectable()
export class CatalogRepository {
  constructor(private readonly db: DatabaseService) {}

  async list(
    tenantId: string,
    query: CatalogListQuery,
  ): Promise<CatalogItem[]> {
    const where = ['tenant_id = $1'];
    const args: unknown[] = [tenantId];

    if (query.category !== '') {
      args.push(query.category);
      where.push(`category = $${args.length}`);
    }
    if (query.search !== '') {
      args.push(`%${escapeLike(query.search)}%`);
      const p = `$${args.length}`;
      where.push(
        `(name ILIKE ${p} OR COALESCE(code, '') ILIKE ${p} OR COALESCE(suggested_supplier, '') ILIKE ${p})`,
      );
    }

    const { rows } = await this.db.query<CatalogRow>(
      `SELECT ${SELECT_COLUMNS} FROM catalog_items WHERE ${where.join(' AND ')} ORDER BY created_at ASC, name ASC`,
      args,
    );
    return rows.map(toCatalogItem);
  }

  /** Si `input.id` no viene, genera el UUID aquí (como Go). created_at y updated_at valen lo mismo. */
  async create(
    tenantId: string,
    userId: string,
    input: SaveCatalogItemInput,
  ): Promise<CatalogItem> {
    const { rows } = await this.db.query<CatalogRow>(
      `INSERT INTO catalog_items (id, tenant_id, code, name, category, unit, unit_cost, suggested_supplier, notes, created_by, created_at, updated_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $11)
		RETURNING ${SELECT_COLUMNS}`,
      [
        input.id ?? randomUUID(),
        tenantId,
        input.code,
        input.name,
        input.category,
        input.unit,
        input.unitCost,
        input.suggestedSupplier,
        input.notes,
        userId,
        new Date(),
      ],
    );
    return toCatalogItem(rows[0]);
  }

  /** PUT completo: sobrescribe todas las columnas editables. Devuelve null si no existe. */
  async update(
    id: string,
    tenantId: string,
    input: SaveCatalogItemInput,
  ): Promise<CatalogItem | null> {
    const { rows } = await this.db.query<CatalogRow>(
      `UPDATE catalog_items
		SET code = $1,
		    name = $2,
		    category = $3,
		    unit = $4,
		    unit_cost = $5,
		    suggested_supplier = $6,
		    notes = $7,
		    updated_at = $8
		WHERE id = $9 AND tenant_id = $10
		RETURNING ${SELECT_COLUMNS}`,
      [
        input.code,
        input.name,
        input.category,
        input.unit,
        input.unitCost,
        input.suggestedSupplier,
        input.notes,
        new Date(),
        id,
        tenantId,
      ],
    );
    return rows[0] ? toCatalogItem(rows[0]) : null;
  }

  async delete(id: string, tenantId: string): Promise<boolean> {
    const result = await this.db.query(
      `DELETE FROM catalog_items WHERE id = $1 AND tenant_id = $2`,
      [id, tenantId],
    );
    return (result.rowCount ?? 0) > 0;
  }
}
