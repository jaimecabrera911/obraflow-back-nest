import { describe, expect, it } from 'vitest';
import {
  computeProjectPayments,
  contractTotalFromBudget,
  resolveAgreements,
} from './payments.business.js';
import type { PaymentsBudgetRow } from './payments.types.js';

const NOW = new Date('2027-01-20T15:00:00.000Z'); // 20-ene-2027 en Bogotá

function budget(over: Partial<PaymentsBudgetRow> = {}): PaymentsBudgetRow {
  return {
    id: 'b1',
    title: 'Obra',
    status: 'approved',
    tax_scheme: 'iva',
    admin_percentage: 10,
    contingency_percentage: 5,
    utility_percentage: 5,
    vat_percentage: 19,
    chapters: [
      {
        name: 'Cap',
        items: [{ description: 'Muro', quantity: 2, unitCostInternal: 1000, marginPercentage: 50 }],
      },
    ],
    payment_agreements: [],
    signature: { signed_at: '2026-12-19T15:00:00.000Z' },
    ...over,
  };
}

function exemptBudget(agreements: unknown[]): PaymentsBudgetRow {
  return budget({
    tax_scheme: 'exempt',
    vat_percentage: 0,
    chapters: [
      { name: 'Cap', items: [{ description: 'Obra', quantity: 1, unitCostInternal: 100000, marginPercentage: 0 }] },
    ],
    payment_agreements: agreements,
  });
}

const FIFO_AGREEMENTS = [
  { id: 'a', description: 'Anticipo', percentage: 30, due_mode: 'signing' },
  { id: 'b', description: 'Avance', percentage: 40, due_mode: 'calendar_days', calendar_days: 30 },
  { id: 'c', description: 'Entrega', percentage: 30, due_mode: 'calendar_days', calendar_days: 60 },
];

describe('contractTotalFromBudget', () => {
  it('calcula el total de venta con IVA desde capítulos (no usa el costo directo)', () => {
    expect(contractTotalFromBudget(budget())).toEqual({ total: 3570, hasBudget: true });
  });

  it('sin propuesta aprobada el contrato es 0', () => {
    expect(contractTotalFromBudget(null)).toEqual({ total: 0, hasBudget: false });
    expect(contractTotalFromBudget(budget({ status: 'draft' }))).toEqual({
      total: 0,
      hasBudget: false,
    });
    expect(contractTotalFromBudget(budget({ status: 'sent' }))).toEqual({
      total: 0,
      hasBudget: false,
    });
  });
});

describe('resolveAgreements', () => {
  it('sin acuerdos usa los 3 hitos por defecto 40/40/20', () => {
    const { agreements, usedDefaults } = resolveAgreements(budget(), NOW);
    expect(usedDefaults).toBe(true);
    expect(agreements.map((a) => a.percentage)).toEqual([40, 40, 20]);
    expect(agreements[0].dueDate).toBe('2026-12-19');
    expect(agreements[1].dueDate).toBeNull();
  });

  it('normaliza acuerdos legacy commercial_days a días calendario', () => {
    const { agreements, usedDefaults } = resolveAgreements(
      budget({
        payment_agreements: [
          { id: 'x', description: 'Pago único', percentage: 100, due_mode: 'commercial_days', commercial_days: 30 },
        ],
      }),
      NOW,
    );
    expect(usedDefaults).toBe(false);
    expect(agreements[0]).toMatchObject({
      dueMode: 'calendar_days',
      dueDate: '2027-01-19',
    });
  });
});

describe('computeProjectPayments', () => {
  it('imputa por FIFO al hito más antiguo, marca vencidos y calcula saldos', () => {
    const calc = computeProjectPayments(
      exemptBudget(FIFO_AGREEMENTS),
      [{ id: 'p1', amount: 35000, date: '2027-01-10' }],
      NOW,
    );
    expect(calc.contractTotal).toBe(100000);
    expect(calc.totalPaid).toBe(35000);
    expect(calc.pendingBalance).toBe(65000);
    expect(calc.progressPercentage).toBe(35);
    expect(calc.milestones.map((m) => m.paidAmount)).toEqual([30000, 5000, 0]);
    expect(calc.milestones[0].status).toBe('collected');
    expect(calc.milestones[1].status).toBe('overdue');
    expect(calc.milestones[1].balance).toBe(35000);
    expect(calc.milestones[1].dueDate).toBe('2027-01-19');
    expect(calc.milestones[2].status).toBe('pending');
    expect(calc.overdueAmount).toBe(35000);
    expect(calc.overdueCount).toBe(1);
    expect(calc.nextDueDate).toBe('2027-01-19');
    expect(calc.creditBalance).toBe(0);
  });

  it('excluye abonos anulados y permite sobrepago como saldo a favor', () => {
    const voided = computeProjectPayments(
      exemptBudget(FIFO_AGREEMENTS),
      [{ id: 'p1', amount: 50000, date: '2027-01-10', voidedAt: '2027-01-11T00:00:00.000Z' }],
      new Date('2026-12-19T15:00:00.000Z'),
    );
    expect(voided.totalPaid).toBe(0);
    expect(voided.milestones[0].status).toBe('pending');

    const overpaid = computeProjectPayments(
      exemptBudget(FIFO_AGREEMENTS),
      [{ id: 'p2', amount: 120000, date: '2027-01-10' }],
      NOW,
    );
    expect(overpaid.totalPaid).toBe(120000);
    expect(overpaid.pendingBalance).toBe(0);
    expect(overpaid.creditBalance).toBe(20000);
    expect(overpaid.milestones.every((m) => m.status === 'collected')).toBe(true);
  });

  it('sin propuesta aprobada el contrato es 0 y usa acuerdos por defecto', () => {
    const calc = computeProjectPayments(null, [], NOW);
    expect(calc.hasBudget).toBe(false);
    expect(calc.usedDefaults).toBe(true);
    expect(calc.contractTotal).toBe(0);
    expect(calc.pendingBalance).toBe(0);
    expect(calc.overdueAmount).toBe(0);
    expect(calc.milestones.map((m) => m.expectedAmount)).toEqual([0, 0, 0]);
  });
});

describe('órdenes de cambio aprobadas en el valor contratado', () => {
  it('suman al contrato y al saldo sin alterar los hitos firmados', () => {
    expect(contractTotalFromBudget(budget(), 500)).toEqual({ total: 4070, hasBudget: true });
    const base = computeProjectPayments(budget(), [], NOW);
    const withCo = computeProjectPayments(budget(), [], NOW, 500);
    expect(withCo.contractTotal).toBe(4070);
    expect(withCo.changeOrdersTotal).toBe(500);
    expect(withCo.pendingBalance).toBe(4070);
    expect(withCo.milestones.slice(0, -1).map((m) => m.expectedAmount)).toEqual(
      base.milestones.map((m) => m.expectedAmount),
    );
    expect(withCo.milestones.at(-1)).toMatchObject({
      id: 'change_orders',
      expectedAmount: 500,
      dueDate: null,
      status: 'pending',
    });
  });

  it('sin propuesta aprobada solo cuentan las órdenes de cambio', () => {
    expect(contractTotalFromBudget(null, 500)).toEqual({ total: 500, hasBudget: false });
    expect(computeProjectPayments(null, [], NOW, 500).pendingBalance).toBe(500);
  });
});
