import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { replaceContacts } from '../common/contacts/replace-contacts.js';
import { escapeLike, isoUtc } from '../common/http/helpers.js';
import type { DbTx } from '../database/transaction.js';
import { DatabaseService } from '../database/database.service.js';
import type {
  SaveOfferingInput,
  SaveSupplierInput,
  Supplier,
  SupplierExpenseSummary,
  SupplierListQuery,
  SupplierOffering,
} from './suppliers.types.js';

type SupplierRow = {
  id: string;
  name: string;
  trade_name: string | null;
  category: string;
  category_id: string | null;
  category_name: string | null;
  department_id: string | null;
  department_name: string | null;
  city_id: string | null;
  city_name: string | null;
  address: string | null;
  document_type: string | null;
  tax_id: string | null;
  phone: string | null;
  email: string | null;
  bank_info: string | null;
  notes: string | null;
  is_active: boolean;
  preferred_payment_method_id: string | null;
  preferred_payment_method_name: string | null;
  offerings_count: number;
  contacts: Supplier['contacts'] | null;
  created_at: string;
  updated_at: string;
};

type OfferingRow = {
  id: string;
  supplier_id: string;
  supplier_name: string;
  supplier_phone: string | null;
  supplier_category: string;
  catalog_item_id: string;
  item_name: string;
  item_category: string;
  item_unit: string;
  unit_price: number;
  supplier_sku: string | null;
  lead_time_days: number | null;
  is_preferred: boolean;
  min_order_qty: number | null;
  availability: 'in_stock' | 'on_request' | 'out_of_stock';
  stock_quantity: number | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
};

const SUPPLIER_SELECT = `s.id, s.name, s.trade_name, s.category, s.category_id, sc.name AS category_name,
  s.department_id, d.name AS department_name, s.city_id, ci.name AS city_name, s.address, s.document_type, s.tax_id, s.phone, s.email, s.bank_info, s.notes, s.is_active,
  s.preferred_payment_method_id, pm.name AS preferred_payment_method_name,
  (SELECT COUNT(*) FROM supplier_offerings o WHERE o.supplier_id = s.id) AS offerings_count,
  (SELECT COALESCE(json_agg(json_build_object('id', ct.id, 'name', ct.name, 'jobTitle', ct.job_title, 'email', ct.email,
      'phone', ct.phone, 'address', ct.address, 'isPrimary', ct.is_primary) ORDER BY ct.is_primary DESC, ct.name), '[]')
    FROM supplier_contacts ct WHERE ct.supplier_id = s.id) AS contacts,
  s.created_at, s.updated_at`;

const SUPPLIER_FROM = `suppliers s
  LEFT JOIN supplier_categories sc ON sc.id = s.category_id
  LEFT JOIN departments d ON d.id = s.department_id
  LEFT JOIN cities ci ON ci.id = s.city_id
  LEFT JOIN payment_methods pm ON pm.id = s.preferred_payment_method_id`;

const OFFERING_SELECT = `o.id, o.supplier_id, s.name AS supplier_name, s.phone AS supplier_phone, s.category AS supplier_category,
  o.catalog_item_id, c.name AS item_name, c.category AS item_category, c.unit AS item_unit,
  o.unit_price, o.supplier_sku, o.lead_time_days, o.is_preferred, o.min_order_qty, o.availability, o.stock_quantity, o.notes, o.created_at, o.updated_at
  FROM supplier_offerings o
  JOIN suppliers s ON s.id = o.supplier_id
  JOIN catalog_items c ON c.id = o.catalog_item_id`;

function toSupplier(r: SupplierRow): Supplier {
  return {
    id: r.id,
    name: r.name,
    tradeName: r.trade_name ?? null,
    category: r.category,
    categoryId: r.category_id,
    categoryName: r.category_name,
    departmentId: r.department_id,
    departmentName: r.department_name,
    cityId: r.city_id,
    cityName: r.city_name,
    address: r.address,
    documentType: r.document_type,
    taxId: r.tax_id,
    phone: r.phone,
    email: r.email,
    bankInfo: r.bank_info,
    notes: r.notes,
    isActive: r.is_active,
    preferredPaymentMethodId: r.preferred_payment_method_id ?? null,
    preferredPaymentMethodName: r.preferred_payment_method_name ?? null,
    offeringsCount: Number(r.offerings_count),
    contacts: r.contacts ?? [],
    createdAt: isoUtc(r.created_at),
    updatedAt: isoUtc(r.updated_at),
  };
}

function toOffering(r: OfferingRow): SupplierOffering {
  return {
    id: r.id,
    supplierId: r.supplier_id,
    supplierName: r.supplier_name,
    supplierPhone: r.supplier_phone,
    supplierCategory: r.supplier_category,
    catalogItemId: r.catalog_item_id,
    itemName: r.item_name,
    itemCategory: r.item_category,
    itemUnit: r.item_unit,
    unitPrice: r.unit_price,
    supplierSku: r.supplier_sku,
    leadTimeDays: r.lead_time_days,
    isPreferred: r.is_preferred,
    minOrderQty: r.min_order_qty,
    availability: r.availability,
    stockQuantity: r.stock_quantity,
    notes: r.notes,
    createdAt: isoUtc(r.created_at),
    updatedAt: isoUtc(r.updated_at),
  };
}

/** Todo el SQL va filtrado por tenant_id. */
@Injectable()
export class SuppliersRepository {
  constructor(private readonly db: DatabaseService) {}

  async list(tenantId: string, q: SupplierListQuery): Promise<Supplier[]> {
    const where = ['s.tenant_id = $1'];
    const args: unknown[] = [tenantId];
    if (!q.includeInactive) where.push('s.is_active = true');
    if (q.category !== '') {
      args.push(q.category);
      where.push(`s.category = $${args.length}`);
    }
    if (q.search !== '') {
      args.push(`%${escapeLike(q.search)}%`);
      const p = `$${args.length}`;
      where.push(
        `(s.name ILIKE ${p} OR COALESCE(s.trade_name, '') ILIKE ${p} OR COALESCE(s.tax_id, '') ILIKE ${p} OR COALESCE(s.phone, '') ILIKE ${p} OR COALESCE(s.email, '') ILIKE ${p})`,
      );
    }
    const { rows } = await this.db.query<SupplierRow>(
      `SELECT ${SUPPLIER_SELECT} FROM ${SUPPLIER_FROM} WHERE ${where.join(' AND ')} ORDER BY s.name ASC`,
      args,
    );
    return rows.map(toSupplier);
  }

  async get(tenantId: string, id: string): Promise<Supplier | null> {
    const { rows } = await this.db.query<SupplierRow>(
      `SELECT ${SUPPLIER_SELECT} FROM ${SUPPLIER_FROM} WHERE s.id = $1 AND s.tenant_id = $2`,
      [id, tenantId],
    );
    return rows[0] ? toSupplier(rows[0]) : null;
  }

  async create(
    tenantId: string,
    userId: string,
    input: SaveSupplierInput,
  ): Promise<string> {
    const id = randomUUID();
    const insert = (db: Pick<DbTx, 'query'>) => db.query(
      `INSERT INTO suppliers (id, tenant_id, name, category, category_id, department_id, city_id, address, document_type, tax_id, phone, email, bank_info, notes, is_active, created_by, trade_name, preferred_payment_method_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)`,
      [
        id,
        tenantId,
        input.name,
        input.category,
        input.categoryId,
        input.departmentId,
        input.cityId,
        input.address,
        input.documentType,
        input.taxId,
        input.phone,
        input.email,
        input.bankInfo,
        input.notes,
        input.isActive ?? true,
        userId || null,
        input.tradeName ?? null,
        input.preferredPaymentMethodId ?? null,
      ],
    );
    const { contacts } = input;
    if (contacts === undefined) await insert(this.db);
    else
      await this.db.transaction(async (tx) => {
        await insert(tx);
        await replaceContacts(tx, 'supplier', id, contacts);
      });
    return id;
  }

  /** PUT completo; is_active se conserva si no viene. false si no existe. */
  async update(
    tenantId: string,
    id: string,
    input: SaveSupplierInput,
  ): Promise<boolean> {
    const write = (db: Pick<DbTx, 'query'>) => db.query(
      `UPDATE suppliers SET name = $1, category = $2, category_id = $3, department_id = $4, city_id = $5, address = $6,
         document_type = $7, tax_id = $8, phone = $9, email = $10,
         bank_info = $11, notes = $12, is_active = COALESCE($13, is_active),
         trade_name = CASE WHEN $16::boolean THEN $17::text ELSE trade_name END,
         preferred_payment_method_id = CASE WHEN $18::boolean THEN $19::uuid ELSE preferred_payment_method_id END, updated_at = now()
       WHERE id = $14 AND tenant_id = $15`,
      [
        input.name,
        input.category,
        input.categoryId,
        input.departmentId,
        input.cityId,
        input.address,
        input.documentType,
        input.taxId,
        input.phone,
        input.email,
        input.bankInfo,
        input.notes,
        input.isActive ?? null,
        id,
        tenantId,
        input.tradeName !== undefined,
        input.tradeName ?? null,
        input.preferredPaymentMethodId !== undefined,
        input.preferredPaymentMethodId ?? null,
      ],
    );
    const { contacts } = input;
    if (contacts === undefined) return ((await write(this.db)).rowCount ?? 0) > 0;
    return this.db.transaction(async (tx) => {
      const found = ((await write(tx)).rowCount ?? 0) > 0;
      if (found) await replaceContacts(tx, 'supplier', id, contacts);
      return found;
    });
  }

  async delete(tenantId: string, id: string): Promise<boolean> {
    const result = await this.db.query(
      `DELETE FROM suppliers WHERE id = $1 AND tenant_id = $2`,
      [id, tenantId],
    );
    return (result.rowCount ?? 0) > 0;
  }

  /** Si hay ciudad, debe pertenecer al departamento indicado; si solo hay departamento, debe existir. */
  async locationIsValid(
    departmentId: string | null,
    cityId: string | null,
  ): Promise<boolean> {
    if (!departmentId) return !cityId;
    const { rows } = await this.db.query<{ found: boolean }>(
      cityId
        ? `SELECT EXISTS (SELECT 1 FROM cities WHERE id = $2 AND department_id = $1) AS found`
        : `SELECT EXISTS (SELECT 1 FROM departments WHERE id = $1) AS found`,
      cityId ? [departmentId, cityId] : [departmentId],
    );
    return rows[0]?.found === true;
  }

  async catalogItemExists(tenantId: string, id: string): Promise<boolean> {
    const { rows } = await this.db.query<{ found: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM catalog_items WHERE id = $1 AND tenant_id = $2) AS found`,
      [id, tenantId],
    );
    return rows[0]?.found === true;
  }

  async listOfferingsBySupplier(
    tenantId: string,
    supplierId: string,
  ): Promise<SupplierOffering[]> {
    const { rows } = await this.db.query<OfferingRow>(
      `SELECT ${OFFERING_SELECT} WHERE o.tenant_id = $1 AND o.supplier_id = $2 ORDER BY c.name ASC`,
      [tenantId, supplierId],
    );
    return rows.map(toOffering);
  }

  async listOfferingsByCatalogItem(
    tenantId: string,
    catalogItemId: string,
  ): Promise<SupplierOffering[]> {
    const { rows } = await this.db.query<OfferingRow>(
      `SELECT ${OFFERING_SELECT} WHERE o.tenant_id = $1 AND o.catalog_item_id = $2 AND s.is_active = true
       ORDER BY o.is_preferred DESC, o.unit_price ASC, s.name ASC`,
      [tenantId, catalogItemId],
    );
    return rows.map(toOffering);
  }

  /** Alta o actualización por (proveedor, insumo). Un insumo tiene como mucho un proveedor preferido. */
  async upsertOffering(
    tenantId: string,
    supplierId: string,
    input: SaveOfferingInput,
  ): Promise<SupplierOffering> {
    const id = await this.db.transaction(async (tx) => {
      if (input.isPreferred) {
        await tx.query(
          `UPDATE supplier_offerings SET is_preferred = false, updated_at = now()
           WHERE tenant_id = $1 AND catalog_item_id = $2 AND supplier_id <> $3 AND is_preferred`,
          [tenantId, input.catalogItemId, supplierId],
        );
      }
      const { rows } = await tx.query<{ id: string }>(
        `INSERT INTO supplier_offerings (id, tenant_id, supplier_id, catalog_item_id, unit_price, supplier_sku, lead_time_days, is_preferred, min_order_qty, availability, stock_quantity, notes)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
         ON CONFLICT (supplier_id, catalog_item_id) DO UPDATE SET
           unit_price = EXCLUDED.unit_price, supplier_sku = EXCLUDED.supplier_sku,
           lead_time_days = EXCLUDED.lead_time_days, is_preferred = EXCLUDED.is_preferred,
           min_order_qty = EXCLUDED.min_order_qty, availability = EXCLUDED.availability,
           stock_quantity = EXCLUDED.stock_quantity, notes = EXCLUDED.notes, updated_at = now()
         RETURNING id`,
        [
          randomUUID(),
          tenantId,
          supplierId,
          input.catalogItemId,
          input.unitPrice,
          input.supplierSku,
          input.leadTimeDays,
          input.isPreferred,
          input.minOrderQty,
          input.availability,
          input.stockQuantity,
          input.notes,
        ],
      );
      return rows[0].id;
    });
    const { rows } = await this.db.query<OfferingRow>(
      `SELECT ${OFFERING_SELECT} WHERE o.id = $1 AND o.tenant_id = $2`,
      [id, tenantId],
    );
    return toOffering(rows[0]);
  }

  async deleteOffering(
    tenantId: string,
    supplierId: string,
    offeringId: string,
  ): Promise<boolean> {
    const result = await this.db.query(
      `DELETE FROM supplier_offerings WHERE id = $1 AND supplier_id = $2 AND tenant_id = $3`,
      [offeringId, supplierId, tenantId],
    );
    return (result.rowCount ?? 0) > 0;
  }

  async expenseSummary(
    tenantId: string,
    supplierId: string,
    projectId?: string,
  ): Promise<SupplierExpenseSummary> {
    const args: unknown[] = [tenantId, supplierId];
    let projectFilter = '';
    if (projectId) {
      args.push(projectId);
      projectFilter = ' AND e.project_id = $3';
    }
    const { rows } = await this.db.query<{
      id: string;
      project_id: string;
      project_name: string;
      concept: string;
      category: string;
      amount: number;
      expense_date: string;
      receipt_url: string;
    }>(
      `SELECT e.id, e.project_id, p.name AS project_name, e.concept, e.category, e.amount, e.expense_date, e.receipt_url
       FROM project_expenses e JOIN projects p ON p.id = e.project_id
       WHERE e.tenant_id = $1 AND e.supplier_id = $2 AND e.approval_status = 'approved'${projectFilter}
       ORDER BY e.expense_date DESC, e.created_at DESC`,
      args,
    );
    const expenses = rows.map((r) => ({
      id: r.id,
      projectId: r.project_id,
      projectName: r.project_name,
      concept: r.concept,
      category: r.category,
      amount: Number(r.amount),
      expenseDate: r.expense_date,
      receiptUrl: r.receipt_url,
    }));
    return {
      supplierId,
      totalSpent: expenses.reduce((acc, e) => acc + e.amount, 0),
      expenseCount: expenses.length,
      expenses,
    };
  }
}
