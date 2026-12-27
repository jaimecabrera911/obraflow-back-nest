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
  it.each(['iva', 'aiu', 'exempt'])('%s: sin costos, márgenes, precios, A.I.U. ni comisión', (scheme) => {
    const out = redactBudget(budget(scheme));
    const it = (out.chapters[0] as { items: Record<string, number>[] }).items[0];
    expect(it).toMatchObject({ id: 'i1', quantity: 2, unitCostInternal: 0, marginPercentage: 0 });
    expect(out).toMatchObject({
      adminPercentage: 0,
      contingencyPercentage: 0,
      utilityPercentage: 0,
      sellerCommissionPercentage: 0,
      vatPercentage: 19,
    });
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
    expect(saved).toMatchObject({ adminPercentage: 10, contingencyPercentage: 5, utilityPercentage: 5 });
  });
});
