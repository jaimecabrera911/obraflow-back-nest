import { describe, expect, it } from 'vitest';
import { redactBudget, restoreHiddenFields } from './budget-redaction.js';
import type { Budget } from './budgets.repository.js';

const budget = (taxScheme: string): Budget => ({
  id: 'b', clientName: 'Ana', title: 'T', version: 1, status: 'draft', taxScheme,
  adminPercentage: 10, contingencyPercentage: 5, utilityPercentage: 5, vatPercentage: 19,
  sellerCommissionPercentage: 3, chapters: [{ id: 'c1', name: 'Obra', items: [{ id: 'i1', quantity: 2, unitCostInternal: 1000, marginPercentage: 50 }] }],
  paymentAgreements: [],
  createdAt: '', updatedAt: '',
});

describe('redactBudget', () => {
  it('IVA: costo pasa a precio de venta, margen 0 y sin comisión; el total de venta no cambia', () => {
    const out = redactBudget(budget('iva'));
    const it = (out.chapters[0] as { items: Record<string, number>[] }).items[0];
    expect(it.unitCostInternal).toBe(1500);
    expect(it.marginPercentage).toBe(0);
    expect(out.sellerCommissionPercentage).toBe(0);
  });

  it('AIU conserva el costo directo (base contractual) pero oculta la comisión', () => {
    const out = redactBudget(budget('aiu'));
    expect((out.chapters[0] as { items: Record<string, number>[] }).items[0].unitCostInternal).toBe(1000);
    expect(out.sellerCommissionPercentage).toBe(0);
  });
});

describe('restoreHiddenFields', () => {
  it('guardar un presupuesto redactado no pisa costo, margen ni comisión reales', () => {
    const stored = budget('iva');
    const incoming = redactBudget(stored);
    const saved = restoreHiddenFields(stored, incoming);
    const it = (saved.chapters[0] as { items: Record<string, number>[] }).items[0];
    expect(it.unitCostInternal).toBe(1000);
    expect(it.marginPercentage).toBe(50);
    expect(saved.sellerCommissionPercentage).toBe(3);
  });
});
