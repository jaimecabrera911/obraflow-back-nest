import type { TaxRate } from './taxes.types.js';

const round2 = (v: number): number =>
  Math.round((v + Number.EPSILON) * 100) / 100;

export interface TaxedCost {
  /** Valor unitario antes de impuestos. */
  unitCostBeforeTax: number;
  /** Valor unitario con los impuestos que suman (IVA, impoconsumo, otros). Las retenciones no suman. */
  unitCostWithTax: number;
  /** Suma de las tasas que incrementan el costo. */
  taxPercentage: number;
}

/**
 * `unitCost` es lo registrado: antes de impuestos, o con ellos si `priceIncludesTax`.
 * Las retenciones (retefuente, reteica) son pasivo fiscal y no cambian el costo del insumo.
 */
export function computeTaxedCost(
  unitCost: number,
  priceIncludesTax: boolean,
  taxes: Pick<TaxRate, 'kind' | 'ratePercent'>[],
): TaxedCost {
  const taxPercentage = taxes
    .filter((t) => t.kind !== 'retention')
    .reduce((sum, t) => sum + t.ratePercent, 0);
  const factor = 1 + taxPercentage / 100;
  if (priceIncludesTax) {
    return {
      unitCostBeforeTax: round2(unitCost / factor),
      unitCostWithTax: unitCost,
      taxPercentage,
    };
  }
  return {
    unitCostBeforeTax: unitCost,
    unitCostWithTax: round2(unitCost * factor),
    taxPercentage,
  };
}
