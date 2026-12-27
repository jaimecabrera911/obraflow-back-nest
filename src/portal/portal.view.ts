/** Modelo público del portal: solo precios de venta. Nunca costos, márgenes ni porcentajes A.I.U. (RN-001). */
import { calcClientTotals, calcLine, round2, type TaxScheme } from '../documents/budget-math.js';
import { isoUtc } from '../common/http/helpers.js';
import { num } from '../documents/format.js';
import { resolveAgreements } from '../payments/payments.business.js';
import type { PaymentsBudgetRow } from '../payments/payments.types.js';

type Raw = Record<string, unknown>;
const asRaw = (v: unknown): Raw => (v && typeof v === 'object' ? (v as Raw) : {});
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const numOf = (...vs: unknown[]): number => {
  for (const v of vs) if (typeof v === 'number' && Number.isFinite(v)) return v;
  return 0;
};

export interface PortalBudgetRow extends PaymentsBudgetRow {
  id: string;
  code: string | null;
  proposal_code: string | null;
  title: string;
  client_name: string;
  changes_requested_at?: string | null;
}

export interface PortalProposal {
  budgetId: string;
  code: string;
  title: string;
  status: string;
  signedAt: string | null;
  signerName: string | null;
  changesRequestedAt: string | null;
  chapters: {
    name: string;
    items: { description: string; unit: string; quantity: number; unitPrice: number; total: number }[];
  }[];
  subtotal: number;
  taxLabel: string;
  taxAmount: number;
  total: number;
  paymentAgreements: { description: string; percentage: number; amount: number }[];
}

/** Misma aritmética que el PDF de la propuesta (builders/proposal.builder.ts). */
export function buildPortalProposal(budget: PortalBudgetRow): PortalProposal {
  const scheme = (['aiu', 'iva', 'exempt'].includes(budget.tax_scheme) ? budget.tax_scheme : 'aiu') as TaxScheme;
  let direct = 0;
  let sale = 0;
  const chapters = (Array.isArray(budget.chapters) ? budget.chapters : []).map((rawChapter) => {
    const chapter = asRaw(rawChapter);
    return {
      name: str(chapter.name),
      items: (Array.isArray(chapter.items) ? chapter.items : []).map((rawItem) => {
        const item = asRaw(rawItem);
        const quantity = numOf(item.quantity);
        const line = calcLine({
          quantity,
          unitCostInternal: numOf(item.unitCostInternal, item.unit_cost_internal),
          marginPercentage: numOf(item.marginPercentage, item.margin_percentage),
        });
        direct += line.directSubtotal;
        sale += line.saleSubtotal;
        return {
          description: str(item.description),
          unit: str(item.unit),
          quantity,
          unitPrice: line.unitSalePrice,
          total: line.saleSubtotal,
        };
      }),
    };
  });

  const totals = calcClientTotals({
    taxScheme: scheme,
    directCost: direct,
    saleSubtotal: sale,
    adminPercentage: budget.admin_percentage,
    contingencyPercentage: budget.contingency_percentage,
    utilityPercentage: budget.utility_percentage,
    vatPercentage: budget.vat_percentage,
  });
  const taxLabel =
    scheme === 'exempt'
      ? 'Impuestos (IVA)'
      : scheme === 'aiu'
        ? `IVA sobre utilidad (${num(budget.vat_percentage)}%)`
        : `IVA general (${num(budget.vat_percentage)}%)`;
  const signature = budget.signature ? asRaw(budget.signature) : {};

  return {
    budgetId: budget.id,
    code: budget.proposal_code || budget.code || '',
    title: budget.title,
    status: budget.status,
    signedAt: str(signature.signed_at) || null,
    signerName: str(signature.signer_name) || null,
    changesRequestedAt: budget.changes_requested_at ? isoUtc(budget.changes_requested_at) : null,
    chapters,
    subtotal: totals.subtotal,
    taxLabel,
    taxAmount: totals.taxAmount,
    total: totals.grandTotal,
    paymentAgreements: resolveAgreements(budget).agreements.map((agreement) => ({
      description: agreement.description,
      percentage: agreement.percentage,
      amount: round2((totals.grandTotal * agreement.percentage) / 100),
    })),
  };
}
