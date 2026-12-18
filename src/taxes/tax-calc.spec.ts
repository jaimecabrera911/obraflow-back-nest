import { describe, expect, it } from 'vitest';
import { computeTaxedCost } from './tax-calc.js';

const iva19 = { kind: 'iva' as const, ratePercent: 19 };
const rete = { kind: 'retention' as const, ratePercent: 2.5 };

describe('computeTaxedCost', () => {
  it('sin impuestos el costo no cambia', () => {
    expect(computeTaxedCost(1000, false, [])).toEqual({
      unitCostBeforeTax: 1000,
      unitCostWithTax: 1000,
      taxPercentage: 0,
    });
  });

  it('suma IVA al valor base', () => {
    expect(computeTaxedCost(100000, false, [iva19]).unitCostWithTax).toBe(
      119000,
    );
  });

  it('desglosa el IVA cuando el precio ya lo incluye', () => {
    const r = computeTaxedCost(119000, true, [iva19]);
    expect(r.unitCostBeforeTax).toBe(100000);
    expect(r.unitCostWithTax).toBe(119000);
  });

  it('las retenciones no suman al costo', () => {
    const r = computeTaxedCost(100000, false, [iva19, rete]);
    expect(r.unitCostWithTax).toBe(119000);
    expect(r.taxPercentage).toBe(19);
  });
});
