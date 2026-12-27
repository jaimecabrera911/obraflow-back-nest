import { Injectable } from '@nestjs/common';
import { isoUtc } from '../common/http/helpers.js';
import { DatabaseService } from '../database/database.service.js';
import type { BankAccount, BankAccountInput, PaymentMethod, PaymentMethodInput } from './treasury.types.js';

interface MethodRow {
  id: string;
  name: string;
  requires_bank: boolean;
  is_active: boolean;
  sort_order: number;
}

interface AccountRow {
  id: string;
  bank_id: string;
  bank_name: string;
  account_type: BankAccount['accountType'];
  account_number: string;
  is_active: boolean;
  supplier_id: string | null;
  created_at: string;
  updated_at: string;
}

const METHOD_SELECT = 'id, name, requires_bank, is_active, sort_order';
const ACCOUNT_SELECT = `SELECT a.id, a.bank_id, b.name AS bank_name, a.account_type, a.account_number, a.is_active, a.supplier_id,
  a.created_at, a.updated_at FROM bank_accounts a JOIN banks b ON b.id = a.bank_id`;

const toMethod = (row: MethodRow): PaymentMethod => ({
  id: row.id,
  name: row.name,
  requiresBank: row.requires_bank,
  isActive: row.is_active,
  sortOrder: row.sort_order,
});

const toAccount = (row: AccountRow): BankAccount => ({
  id: row.id,
  bankId: row.bank_id,
  bankName: row.bank_name,
  accountType: row.account_type,
  accountNumber: row.account_number,
  isActive: row.is_active,
  supplierId: row.supplier_id,
  createdAt: isoUtc(row.created_at),
  updatedAt: isoUtc(row.updated_at),
});

/** Todo el SQL va filtrado por tenant_id. */
@Injectable()
export class TreasuryRepository {
  constructor(private readonly db: DatabaseService) {}

  async listMethods(tenantId: string): Promise<PaymentMethod[]> {
    const { rows } = await this.db.query<MethodRow>(
      `SELECT ${METHOD_SELECT} FROM payment_methods WHERE tenant_id = $1 ORDER BY is_active DESC, sort_order, lower(name)`,
      [tenantId],
    );
    return rows.map(toMethod);
  }

  async insertDefaultMethods(tenantId: string, defaults: ReadonlyArray<readonly [string, boolean]>): Promise<void> {
    for (const [index, [name, requiresBank]] of defaults.entries()) {
      await this.db.query(
        'INSERT INTO payment_methods (tenant_id, name, requires_bank, sort_order) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING',
        [tenantId, name, requiresBank, index + 1],
      );
    }
  }

  async createMethod(tenantId: string, input: PaymentMethodInput): Promise<PaymentMethod> {
    const { rows } = await this.db.query<MethodRow>(
      `INSERT INTO payment_methods (tenant_id, name, requires_bank, is_active, sort_order)
       VALUES ($1, $2, $3, $4, COALESCE($5::int, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM payment_methods WHERE tenant_id = $1)))
       RETURNING ${METHOD_SELECT}`,
      [tenantId, input.name, input.requiresBank, input.isActive, input.sortOrder ?? null],
    );
    return toMethod(rows[0]);
  }

  async updateMethod(tenantId: string, id: string, input: PaymentMethodInput): Promise<PaymentMethod | null> {
    const { rows } = await this.db.query<MethodRow>(
      `UPDATE payment_methods SET name = $3, requires_bank = $4, is_active = $5, sort_order = $6, updated_at = now()
       WHERE tenant_id = $1 AND id = $2 RETURNING ${METHOD_SELECT}`,
      [tenantId, id, input.name, input.requiresBank, input.isActive, input.sortOrder],
    );
    return rows[0] ? toMethod(rows[0]) : null;
  }

  async methodInUse(tenantId: string, method: PaymentMethod): Promise<boolean> {
    const { rows } = await this.db.query<{ used: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM project_payments WHERE tenant_id = $1 AND lower(method) = lower($3))
           OR EXISTS (SELECT 1 FROM project_expenses WHERE tenant_id = $1 AND lower(payment_method) = lower($3))
           OR EXISTS (SELECT 1 FROM suppliers WHERE tenant_id = $1 AND preferred_payment_method_id = $2) AS used`,
      [tenantId, method.id, method.name],
    );
    return rows[0]?.used === true;
  }

  async deleteMethod(tenantId: string, id: string): Promise<void> {
    await this.db.query('DELETE FROM payment_methods WHERE tenant_id = $1 AND id = $2', [tenantId, id]);
  }

  /** `supplierId` null = cuentas de la empresa. */
  async listAccounts(tenantId: string, supplierId: string | null): Promise<BankAccount[]> {
    const { rows } = await this.db.query<AccountRow>(
      `${ACCOUNT_SELECT} WHERE a.tenant_id = $1 AND a.supplier_id IS NOT DISTINCT FROM $2::uuid
       ORDER BY a.is_active DESC, lower(b.name), a.created_at`,
      [tenantId, supplierId],
    );
    return rows.map(toAccount);
  }

  async findAccount(tenantId: string, id: string): Promise<BankAccount | null> {
    const { rows } = await this.db.query<AccountRow>(`${ACCOUNT_SELECT} WHERE a.tenant_id = $1 AND a.id = $2`, [tenantId, id]);
    return rows[0] ? toAccount(rows[0]) : null;
  }

  async findBank(tenantId: string, bankId: string): Promise<{ isActive: boolean } | null> {
    const { rows } = await this.db.query<{ is_active: boolean }>('SELECT is_active FROM banks WHERE tenant_id = $1 AND id = $2', [
      tenantId,
      bankId,
    ]);
    return rows[0] ? { isActive: rows[0].is_active } : null;
  }

  async supplierExists(tenantId: string, supplierId: string): Promise<boolean> {
    const { rowCount } = await this.db.query('SELECT 1 FROM suppliers WHERE tenant_id = $1 AND id = $2', [tenantId, supplierId]);
    return Boolean(rowCount);
  }

  async createAccount(tenantId: string, supplierId: string | null, input: BankAccountInput): Promise<string> {
    const { rows } = await this.db.query<{ id: string }>(
      `INSERT INTO bank_accounts (tenant_id, supplier_id, bank_id, account_type, account_number, is_active)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [tenantId, supplierId, input.bankId, input.accountType, input.accountNumber, input.isActive],
    );
    return rows[0].id;
  }

  async updateAccount(tenantId: string, id: string, input: BankAccountInput): Promise<void> {
    await this.db.query(
      `UPDATE bank_accounts SET bank_id = $3, account_type = $4, account_number = $5, is_active = $6, updated_at = now()
       WHERE tenant_id = $1 AND id = $2`,
      [tenantId, id, input.bankId, input.accountType, input.accountNumber, input.isActive],
    );
  }

  async accountInUse(tenantId: string, id: string): Promise<boolean> {
    const { rows } = await this.db.query<{ used: boolean }>(
      'SELECT EXISTS (SELECT 1 FROM project_payments WHERE tenant_id = $1 AND bank_account_id = $2) AS used',
      [tenantId, id],
    );
    return rows[0]?.used === true;
  }

  async deleteAccount(tenantId: string, id: string): Promise<void> {
    await this.db.query('DELETE FROM bank_accounts WHERE tenant_id = $1 AND id = $2', [tenantId, id]);
  }
}
