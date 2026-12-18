import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { escapeLike, isoUtc } from '../common/http/helpers.js';
import { DatabaseService } from '../database/database.service.js';
import { computeTaxedCost } from '../taxes/tax-calc.js';
import type { TaxKind, TaxRate } from '../taxes/taxes.types.js';
import type { DbTx } from '../database/transaction.js';
import {
  GroupsRepository,
  groupPath,
  loadGroupNodes,
} from './groups/groups.repository.js';
import { computeSuggestedPrice } from './catalog-price.js';
import { ApiError } from '../common/http/api-error.js';
import type {
  CatalogCategory,
  CatalogKind,
  OfferAvailability,
} from './catalog.schemas.js';
import type {
  CatalogItem,
  CatalogListQuery,
  CatalogOffer,
  SaveCatalogItemInput,
} from './catalog.types.js';

const SELECT_COLUMNS = `id, code, name, category, unit, unit_cost, suggested_supplier, notes, price_includes_tax, kind, group_id, brand, color, finish, swatch_hex, created_at, updated_at`;

type CatalogRow = {
  id: string;
  code: string | null;
  name: string;
  category: CatalogCategory;
  unit: string;
  unit_cost: number; // bigint -> number en el core
  suggested_supplier: string | null;
  notes: string | null;
  price_includes_tax: boolean;
  kind: CatalogKind;
  group_id: string | null;
  brand: string | null;
  color: string | null;
  finish: string | null;
  swatch_hex: string | null;
  created_at: string;
  updated_at: string;
};

type TaxLinkRow = {
  catalog_item_id: string;
  id: string;
  name: string;
  kind: TaxKind;
  rate_percent: number;
  is_active: boolean;
};

type OfferRow = {
  catalog_item_id: string;
  id: string;
  supplier_id: string;
  supplier_name: string;
  supplier_sku: string | null;
  lead_time_days: number | null;
  min_order_qty: number | null;
  availability: OfferAvailability;
  stock_quantity: number | null;
  unit_price: number;
  is_preferred: boolean;
  notes: string | null;
};

async function loadOffers(
  db: DbTx,
  tenantId: string,
  itemIds: string[],
): Promise<Map<string, CatalogOffer[]>> {
  const byItem = new Map<string, CatalogOffer[]>();
  if (itemIds.length === 0) return byItem;
  const { rows } = await db.query<OfferRow>(
    `SELECT o.catalog_item_id, o.id, o.supplier_id, s.name AS supplier_name, o.supplier_sku, o.lead_time_days,
            o.min_order_qty, o.availability, o.stock_quantity, o.unit_price, o.is_preferred, o.notes
     FROM supplier_offerings o JOIN suppliers s ON s.id = o.supplier_id
     WHERE o.tenant_id = $1 AND s.is_active = true AND o.catalog_item_id = ANY($2::uuid[])
     ORDER BY o.is_preferred DESC, o.unit_price ASC, s.name ASC`,
    [tenantId, itemIds],
  );
  for (const r of rows) {
    const list = byItem.get(r.catalog_item_id) ?? [];
    list.push({
      offeringId: r.id,
      supplierId: r.supplier_id,
      supplierName: r.supplier_name,
      supplierSku: r.supplier_sku,
      leadTimeDays: r.lead_time_days,
      minOrderQty: r.min_order_qty,
      availability: r.availability,
      stockQuantity: r.stock_quantity,
      unitPrice: Number(r.unit_price),
      isPreferred: r.is_preferred,
      isBestPrice: false,
      notes: r.notes,
    });
    byItem.set(r.catalog_item_id, list);
  }
  for (const list of byItem.values()) {
    const best = Math.min(...list.map((o) => o.unitPrice));
    for (const o of list) o.isBestPrice = o.unitPrice === best;
  }
  return byItem;
}

type GroupInfo = {
  groupName: string;
  subgroup: string | null;
  groupPath: string;
};

/** Nombre del grupo raíz, resto de la ruta como subgrupo y ruta completa, por ítem. */
async function loadGroupInfo(
  db: DbTx,
  tenantId: string,
  rows: CatalogRow[],
): Promise<Map<string, GroupInfo>> {
  const out = new Map<string, GroupInfo>();
  if (!rows.some((r) => r.group_id)) return out;
  const nodes = await loadGroupNodes(db, tenantId);
  for (const r of rows) {
    if (!r.group_id) continue;
    const path = groupPath(nodes, r.group_id);
    if (path.length === 0) continue;
    out.set(r.id, {
      groupName: path[0],
      subgroup: path.length > 1 ? path.slice(1).join(' / ') : null,
      groupPath: path.join(' / '),
    });
  }
  return out;
}

function toCatalogItem(
  row: CatalogRow,
  taxes: TaxRate[] = [],
  offers: CatalogOffer[] = [],
  group?: GroupInfo,
): CatalogItem {
  const suggested = computeSuggestedPrice(offers, row.unit_cost);
  const taxed = computeTaxedCost(row.unit_cost, row.price_includes_tax, taxes);
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    category: row.category,
    unit: row.unit,
    unitCost: row.unit_cost,
    suggestedSupplier: row.suggested_supplier,
    notes: row.notes,
    kind: row.kind,
    groupId: row.group_id,
    groupName: group?.groupName ?? null,
    subgroup: group?.subgroup ?? null,
    groupPath: group?.groupPath ?? null,
    brand: row.brand,
    color: row.color,
    finish: row.finish,
    swatchHex: row.swatch_hex,
    offers,
    priceMin: offers.length
      ? Math.min(...offers.map((o) => o.unitPrice))
      : null,
    priceMax: offers.length
      ? Math.max(...offers.map((o) => o.unitPrice))
      : null,
    suggestedPrice: suggested?.price ?? null,
    priceSource: suggested?.source ?? null,
    priceIncludesTax: row.price_includes_tax,
    taxes,
    ...taxed,
    createdAt: isoUtc(row.created_at),
    updatedAt: isoUtc(row.updated_at),
  };
}

async function loadTaxes(
  db: DbTx,
  itemIds: string[],
): Promise<Map<string, TaxRate[]>> {
  const byItem = new Map<string, TaxRate[]>();
  if (itemIds.length === 0) return byItem;
  const { rows } = await db.query<TaxLinkRow>(
    `SELECT l.catalog_item_id, t.id, t.name, t.kind, t.rate_percent::float8 AS rate_percent, t.is_active
     FROM catalog_item_taxes l JOIN tax_rates t ON t.id = l.tax_rate_id
     WHERE l.catalog_item_id = ANY($1::uuid[]) ORDER BY t.kind, t.rate_percent DESC, t.name`,
    [itemIds],
  );
  for (const r of rows) {
    const list = byItem.get(r.catalog_item_id) ?? [];
    list.push({
      id: r.id,
      name: r.name,
      kind: r.kind,
      ratePercent: r.rate_percent,
      isActive: r.is_active,
    });
    byItem.set(r.catalog_item_id, list);
  }
  return byItem;
}

/** Reemplaza los impuestos del insumo; todos deben ser del tenant y estar activos. */
async function replaceTaxes(
  tx: DbTx,
  tenantId: string,
  itemId: string,
  taxIds: string[],
): Promise<void> {
  if (taxIds.length > 0) {
    const { rows } = await tx.query(
      `SELECT 1 FROM tax_rates WHERE tenant_id = $1 AND is_active = true AND id = ANY($2::uuid[])`,
      [tenantId, taxIds],
    );
    if (rows.length !== taxIds.length)
      throw new ApiError(
        400,
        'VALIDATION_ERROR',
        'Algún impuesto no existe o está inactivo',
      );
  }
  await tx.query(`DELETE FROM catalog_item_taxes WHERE catalog_item_id = $1`, [
    itemId,
  ]);
  if (taxIds.length > 0)
    await tx.query(
      `INSERT INTO catalog_item_taxes (catalog_item_id, tax_rate_id) SELECT $1, unnest($2::uuid[])`,
      [itemId, taxIds],
    );
}

/** Equivalente a PGRepository de internal/catalog. Todo el SQL va filtrado por tenant_id. */
@Injectable()
export class CatalogRepository {
  constructor(
    private readonly db: DatabaseService,
    private readonly groups: GroupsRepository,
  ) {}

  /** undefined = no tocar; null = sin grupo. Acepta groupId o, por compatibilidad, groupName/subgroup. */
  private async resolveGroupId(
    tx: DbTx,
    tenantId: string,
    input: SaveCatalogItemInput,
  ): Promise<string | null | undefined> {
    if (input.groupId !== undefined) {
      if (input.groupId === null) return null;
      const nodes = await loadGroupNodes(tx, tenantId);
      if (!nodes.has(input.groupId))
        throw new ApiError(400, 'VALIDATION_ERROR', 'El grupo no existe');
      return input.groupId;
    }
    if (input.groupName === undefined) return undefined;
    if (!input.groupName) return null;
    const root = await this.groups.findOrCreate(
      tx,
      tenantId,
      null,
      input.groupName,
      null,
    );
    if (!input.subgroup) return root;
    return this.groups.findOrCreate(tx, tenantId, root, input.subgroup, null);
  }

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
        `(name ILIKE ${p} OR COALESCE(code, '') ILIKE ${p} OR COALESCE(suggested_supplier, '') ILIKE ${p}
          OR COALESCE(brand, '') ILIKE ${p} OR COALESCE(color, '') ILIKE ${p} OR COALESCE(finish, '') ILIKE ${p}
          OR group_id IN (SELECT c.id FROM catalog_groups c LEFT JOIN catalog_groups pr ON pr.id = c.parent_id
                          WHERE c.tenant_id = $1 AND (c.name ILIKE ${p} OR pr.name ILIKE ${p}))
          OR EXISTS (SELECT 1 FROM supplier_offerings so JOIN suppliers ss ON ss.id = so.supplier_id
                     WHERE so.catalog_item_id = catalog_items.id
                       AND (ss.name ILIKE ${p} OR COALESCE(so.supplier_sku, '') ILIKE ${p})))`,
      );
    }
    if (query.kind) {
      args.push(query.kind);
      where.push(`kind = $${args.length}`);
    }
    if (query.groupId) {
      // El grupo elegido incluye a todos sus subgrupos.
      args.push(query.groupId);
      where.push(
        `group_id IN (WITH RECURSIVE d AS (
           SELECT id FROM catalog_groups WHERE id = $${args.length} AND tenant_id = $1
           UNION ALL SELECT c.id FROM catalog_groups c JOIN d ON c.parent_id = d.id
         ) SELECT id FROM d)`,
      );
    }
    if (query.supplierId || query.availability) {
      const cond = [
        'so.catalog_item_id = catalog_items.id',
        'so.tenant_id = catalog_items.tenant_id',
      ];
      if (query.supplierId) {
        args.push(query.supplierId);
        cond.push(`so.supplier_id = $${args.length}`);
      }
      if (query.availability) {
        args.push(query.availability);
        cond.push(`so.availability = $${args.length}`);
      }
      where.push(
        `EXISTS (SELECT 1 FROM supplier_offerings so WHERE ${cond.join(' AND ')})`,
      );
    }

    const { rows } = await this.db.query<CatalogRow>(
      `SELECT ${SELECT_COLUMNS} FROM catalog_items WHERE ${where.join(' AND ')} ORDER BY created_at ASC, name ASC`,
      args,
    );
    const taxes = await loadTaxes(
      this.db,
      rows.map((r) => r.id),
    );
    const offers = await loadOffers(
      this.db,
      tenantId,
      rows.map((r) => r.id),
    );
    const groups = await loadGroupInfo(this.db, tenantId, rows);
    return rows.map((r) =>
      toCatalogItem(r, taxes.get(r.id), offers.get(r.id), groups.get(r.id)),
    );
  }

  /** Si `input.id` no viene, genera el UUID aquí (como Go). created_at y updated_at valen lo mismo. */
  async create(
    tenantId: string,
    userId: string,
    input: SaveCatalogItemInput,
  ): Promise<CatalogItem> {
    return this.db.transaction(async (tx) => {
      const groupId = await this.resolveGroupId(tx, tenantId, input);
      const { rows } = await tx.query<CatalogRow>(
        `INSERT INTO catalog_items (id, tenant_id, code, name, category, unit, unit_cost, suggested_supplier, notes, price_includes_tax, kind, group_id, brand, color, finish, swatch_hex, created_by, created_at, updated_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $18)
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
          input.priceIncludesTax ?? false,
          input.kind ?? 'insumo',
          groupId ?? null,
          input.brand ?? null,
          input.color ?? null,
          input.finish ?? null,
          input.swatchHex ?? null,
          userId,
          new Date(),
        ],
      );
      const taxIds = input.taxIds ?? [];
      await replaceTaxes(tx, tenantId, rows[0].id, taxIds);
      const taxes = await loadTaxes(tx, [rows[0].id]);
      const offers = await loadOffers(tx, tenantId, [rows[0].id]);
      const group = await loadGroupInfo(tx, tenantId, rows);
      return toCatalogItem(
        rows[0],
        taxes.get(rows[0].id),
        offers.get(rows[0].id),
        group.get(rows[0].id),
      );
    });
  }

  /** PUT completo: sobrescribe todas las columnas editables. Devuelve null si no existe. */
  async update(
    id: string,
    tenantId: string,
    input: SaveCatalogItemInput,
  ): Promise<CatalogItem | null> {
    return this.db.transaction(async (tx) => {
      // Campos del catálogo unificado: solo se tocan los que vienen (undefined = conservar).
      const groupId = await this.resolveGroupId(tx, tenantId, input);
      const extra: [string, unknown][] = [
        ['kind', input.kind],
        ['group_id', groupId],
        ['brand', input.brand],
        ['color', input.color],
        ['finish', input.finish],
        ['swatch_hex', input.swatchHex],
      ];
      const extraArgs: unknown[] = [];
      const extraSets = extra
        .filter(([, v]) => v !== undefined)
        .map(([col, v]) => {
          extraArgs.push(v);
          return `${col} = $${11 + extraArgs.length},`;
        })
        .join('\n\t\t    ');
      const { rows } = await tx.query<CatalogRow>(
        `UPDATE catalog_items
		SET price_includes_tax = COALESCE($11, price_includes_tax),
		    ${extraSets}
		    code = $1,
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
          input.priceIncludesTax ?? null,
          ...extraArgs,
        ],
      );
      if (!rows[0]) return null;
      if (input.taxIds !== undefined)
        await replaceTaxes(tx, tenantId, id, input.taxIds);
      const taxes = await loadTaxes(tx, [id]);
      const offers = await loadOffers(tx, tenantId, [id]);
      const group = await loadGroupInfo(tx, tenantId, rows);
      return toCatalogItem(
        rows[0],
        taxes.get(id),
        offers.get(id),
        group.get(id),
      );
    });
  }

  async delete(id: string, tenantId: string): Promise<boolean> {
    const result = await this.db.query(
      `DELETE FROM catalog_items WHERE id = $1 AND tenant_id = $2`,
      [id, tenantId],
    );
    return (result.rowCount ?? 0) > 0;
  }
}
