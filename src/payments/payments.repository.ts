import { Injectable } from '@nestjs/common';
import { isoUtc } from '../common/http/helpers.js';
import { DatabaseService } from '../database/database.service.js';
import type {
  PaymentDto,
  PaymentRow,
  PaymentsBudgetRow,
  PaymentsProjectRow,
} from './payments.types.js';

const PROJECT_COLS = `id, code, name, address, client_name, status, currency, budget_id`;
const BUDGET_COLS = `id, title, status, tax_scheme, admin_percentage, contingency_percentage, utility_percentage, vat_percentage, chapters, payment_agreements, signature`;
const PAYMENT_COLS = `pp.id, pp.project_id, pp.amount, pp.method, to_char(pp.paid_on, 'YYYY-MM-DD') AS paid_on, pp.reference, pp.bank_id, b.name AS bank_name, pp.bank_account_id, pp.created_at, pp.voided_at, pp.void_reason, pp.updated_at`;

export function toPaymentDto(row: PaymentRow): PaymentDto {
  return {
    id: row.id,
    projectId: row.project_id,
    amount: Number(row.amount),
    method: row.method,
    date: row.paid_on,
    reference: row.reference,
    bankId: row.bank_id,
    bankName: row.bank_name,
    bankAccountId: row.bank_account_id ?? null,
    createdAt: isoUtc(row.created_at) ?? '',
    voidedAt: row.voided_at ? isoUtc(row.voided_at) : null,
    voidReason: row.void_reason,
  };
}

@Injectable()
export class PaymentsRepository {
  constructor(private readonly db: DatabaseService) {}

  async listProjects(tenantId: string, onlyUserId?: string): Promise<PaymentsProjectRow[]> {
    const { rows } = await this.db.query<PaymentsProjectRow>(
      `SELECT ${PROJECT_COLS}
       FROM projects
       WHERE tenant_id = $1
         AND ($2::uuid IS NULL OR id IN (SELECT project_id FROM project_members WHERE user_id = $2 AND tenant_id = $1))
       ORDER BY name`,
      [tenantId, onlyUserId ?? null],
    );
    return rows;
  }

  async findProject(
    tenantId: string,
    projectId: string,
    onlyUserId?: string,
  ): Promise<PaymentsProjectRow | null> {
    const { rows } = await this.db.query<PaymentsProjectRow>(
      `SELECT ${PROJECT_COLS}
       FROM projects
       WHERE tenant_id = $1 AND id = $2
         AND ($3::uuid IS NULL OR id IN (SELECT project_id FROM project_members WHERE user_id = $3 AND tenant_id = $1))`,
      [tenantId, projectId, onlyUserId ?? null],
    );
    return rows[0] ?? null;
  }

  async findBudget(tenantId: string, budgetId: string): Promise<PaymentsBudgetRow | null> {
    const { rows } = await this.db.query<PaymentsBudgetRow>(
      `SELECT ${BUDGET_COLS} FROM budgets WHERE id = $1 AND tenant_id = $2 AND status IN ('approved', 'frozen')`,
      [budgetId, tenantId],
    );
    return rows[0] ?? null;
  }

  async findBudgetsByIds(tenantId: string, budgetIds: string[]): Promise<Map<string, PaymentsBudgetRow>> {
    const unique = [...new Set(budgetIds.filter(Boolean))];
    if (unique.length === 0) return new Map();
    const { rows } = await this.db.query<PaymentsBudgetRow>(
      `SELECT ${BUDGET_COLS} FROM budgets WHERE tenant_id = $1 AND id = ANY($2::uuid[]) AND status IN ('approved', 'frozen')`,
      [tenantId, unique],
    );
    return new Map(rows.map((row) => [row.id, row]));
  }

  /** Valor de venta (nunca costo) de las órdenes de cambio aprobadas, por obra. */
  async approvedChangeOrderTotals(tenantId: string, projectIds: string[]): Promise<Map<string, number>> {
    if (projectIds.length === 0) return new Map();
    const { rows } = await this.db.query<{ project_id: string; total: number | string }>(
      `SELECT project_id, SUM(sale_amount) AS total
       FROM project_change_orders
       WHERE tenant_id = $1 AND project_id = ANY($2::uuid[]) AND status = 'approved'
       GROUP BY project_id`,
      [tenantId, projectIds],
    );
    return new Map(rows.map((row) => [row.project_id, Number(row.total)]));
  }

  async findBank(
    tenantId: string,
    bankId: string,
  ): Promise<{ id: string; name: string; isActive: boolean } | null> {
    const { rows } = await this.db.query<{ id: string; name: string; is_active: boolean }>(
      'SELECT id, name, is_active FROM banks WHERE id = $1 AND tenant_id = $2',
      [bankId, tenantId],
    );
    if (!rows[0]) return null;
    return { id: rows[0].id, name: rows[0].name, isActive: rows[0].is_active };
  }

  async listPayments(tenantId: string, projectId: string): Promise<PaymentDto[]> {
    const { rows } = await this.db.query<PaymentRow>(
      `SELECT ${PAYMENT_COLS}
       FROM project_payments pp
       LEFT JOIN banks b ON b.id = pp.bank_id
       WHERE pp.tenant_id = $1 AND pp.project_id = $2
       ORDER BY pp.paid_on, pp.created_at, pp.id`,
      [tenantId, projectId],
    );
    return rows.map(toPaymentDto);
  }

  async listPaymentsForProjects(tenantId: string, projectIds: string[]): Promise<Map<string, PaymentDto[]>> {
    const unique = [...new Set(projectIds.filter(Boolean))];
    const grouped = new Map<string, PaymentDto[]>();
    for (const id of unique) grouped.set(id, []);
    if (unique.length === 0) return grouped;
    const { rows } = await this.db.query<PaymentRow>(
      `SELECT ${PAYMENT_COLS}
       FROM project_payments pp
       LEFT JOIN banks b ON b.id = pp.bank_id
       WHERE pp.tenant_id = $1 AND pp.project_id = ANY($2::uuid[])
       ORDER BY pp.paid_on, pp.created_at, pp.id`,
      [tenantId, unique],
    );
    for (const row of rows) {
      const dto = toPaymentDto(row);
      const list = grouped.get(dto.projectId) ?? [];
      list.push(dto);
      grouped.set(dto.projectId, list);
    }
    return grouped;
  }

  async findPayment(tenantId: string, projectId: string, paymentId: string): Promise<PaymentDto | null> {
    const { rows } = await this.db.query<PaymentRow>(
      `SELECT ${PAYMENT_COLS}
       FROM project_payments pp
       LEFT JOIN banks b ON b.id = pp.bank_id
       WHERE pp.id = $1 AND pp.project_id = $2 AND pp.tenant_id = $3`,
      [paymentId, projectId, tenantId],
    );
    return rows[0] ? toPaymentDto(rows[0]) : null;
  }

  async addPayment(
    tenantId: string,
    projectId: string,
    userId: string,
    input: {
      amount: number;
      method: string;
      date: string;
      reference: string | null;
      bankId: string | null;
      bankAccountId: string | null;
    },
  ): Promise<PaymentDto | null> {
    const { rows } = await this.db.query<PaymentRow>(
      `WITH inserted AS (
         INSERT INTO project_payments (tenant_id, project_id, amount, method, paid_on, reference, bank_id, created_by, updated_at, bank_account_id)
         SELECT $1, p.id, $3, $4, $5::date, $6, $7, $8, now(), $9
         FROM projects p
         WHERE p.id = $2 AND p.tenant_id = $1
         RETURNING *
       )
       SELECT ${PAYMENT_COLS}
       FROM inserted pp
       LEFT JOIN banks b ON b.id = pp.bank_id`,
      [
        tenantId,
        projectId,
        input.amount,
        input.method,
        input.date,
        input.reference,
        input.bankId,
        userId,
        input.bankAccountId,
      ],
    );
    return rows[0] ? toPaymentDto(rows[0]) : null;
  }

  async updatePayment(
    tenantId: string,
    projectId: string,
    paymentId: string,
    input: {
      amount: number;
      method: string;
      date: string;
      reference: string | null;
      bankId: string | null;
      bankAccountId: string | null;
    },
  ): Promise<PaymentDto | null> {
    const { rows } = await this.db.query<PaymentRow>(
      `WITH updated AS (
         UPDATE project_payments
         SET amount = $4, method = $5, paid_on = $6::date, reference = $7, bank_id = $8, bank_account_id = $9, updated_at = now()
         WHERE id = $1 AND project_id = $2 AND tenant_id = $3 AND voided_at IS NULL
         RETURNING *
       )
       SELECT ${PAYMENT_COLS}
       FROM updated pp
       LEFT JOIN banks b ON b.id = pp.bank_id`,
      [
        paymentId,
        projectId,
        tenantId,
        input.amount,
        input.method,
        input.date,
        input.reference,
        input.bankId,
        input.bankAccountId,
      ],
    );
    return rows[0] ? toPaymentDto(rows[0]) : null;
  }

  async voidPayment(
    tenantId: string,
    projectId: string,
    paymentId: string,
    userId: string,
    reason: string,
  ): Promise<PaymentDto | null> {
    const { rows } = await this.db.query<PaymentRow>(
      `WITH updated AS (
         UPDATE project_payments
         SET voided_at = now(), voided_by = $4, void_reason = $5, updated_at = now()
         WHERE id = $1 AND project_id = $2 AND tenant_id = $3 AND voided_at IS NULL
         RETURNING *
       )
       SELECT ${PAYMENT_COLS}
       FROM updated pp
       LEFT JOIN banks b ON b.id = pp.bank_id`,
      [paymentId, projectId, tenantId, userId, reason],
    );
    return rows[0] ? toPaymentDto(rows[0]) : null;
  }

  async deletePayment(tenantId: string, projectId: string, paymentId: string): Promise<boolean> {
    const res = await this.db.query(
      'DELETE FROM project_payments WHERE id = $1 AND project_id = $2 AND tenant_id = $3',
      [paymentId, projectId, tenantId],
    );
    return (res.rowCount ?? 0) > 0;
  }
}
