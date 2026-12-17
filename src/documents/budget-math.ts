/** Port de projecta-mobile/src/lib/budget-math.ts (solo lo necesario para documentos al cliente). */
export type TaxScheme = 'aiu' | 'iva' | 'exempt';

export const round2 = (v: number): number => Math.round((v + Number.EPSILON) * 100) / 100;
const safe = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

export interface BudgetLine {
  quantity: number;
  unitCostInternal: number;
  marginPercentage: number;
}

export function calcLine(line: BudgetLine) {
  const qty = safe(line.quantity);
  const cost = safe(line.unitCostInternal);
  const unitSalePrice = round2(cost * (1 + safe(line.marginPercentage) / 100));
  return {
    directSubtotal: round2(qty * cost),
    unitSalePrice,
    saleSubtotal: round2(qty * unitSalePrice),
  };
}

export interface TaxInput {
  taxScheme: TaxScheme;
  directCost: number;
  saleSubtotal: number;
  adminPercentage: number;
  contingencyPercentage: number;
  utilityPercentage: number;
  vatPercentage: number;
}

/** Totales visibles para el cliente: nunca incluye margen ni comisión (RN-001). */
export interface ClientTotals {
  subtotal: number;
  taxAmount: number;
  grandTotal: number;
}

export function calcClientTotals(input: TaxInput): ClientTotals {
  const direct = round2(safe(input.directCost));
  const vat = safe(input.vatPercentage);
  if (input.taxScheme === 'aiu') {
    const admin = round2((direct * safe(input.adminPercentage)) / 100);
    const cont = round2((direct * safe(input.contingencyPercentage)) / 100);
    const util = round2((direct * safe(input.utilityPercentage)) / 100);
    const subtotal = round2(direct + admin + cont + util);
    const taxAmount = round2((util * vat) / 100);
    return { subtotal, taxAmount, grandTotal: round2(subtotal + taxAmount) };
  }
  const subtotal = round2(safe(input.saleSubtotal));
  if (input.taxScheme === 'exempt' || vat === 0) {
    return { subtotal, taxAmount: 0, grandTotal: subtotal };
  }
  const taxAmount = round2((subtotal * vat) / 100);
  return { subtotal, taxAmount, grandTotal: round2(subtotal + taxAmount) };
}
