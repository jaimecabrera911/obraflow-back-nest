export const TAX_KINDS = ['iva', 'impoconsumo', 'retention', 'other'] as const;
export type TaxKind = (typeof TAX_KINDS)[number];

export interface TaxRate {
  id: string;
  name: string;
  kind: TaxKind;
  ratePercent: number;
  isActive: boolean;
}

export interface SaveTaxRateInput {
  name: string;
  kind: TaxKind;
  ratePercent: number;
  isActive: boolean;
}
