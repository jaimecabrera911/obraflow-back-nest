import { calcClientTotals, calcLine, round2, type TaxScheme } from '../budget-math.js';
import { dateLong, dateTime, money, num } from '../format.js';
import {
  addAgreementTerm,
  formatShortDate,
  getBogotaBaseDate,
  parseIsoDate,
} from '../calendar-days.js';
import type { BudgetRow, CompanyIdentity } from '../documents.types.js';

type Raw = Record<string, unknown>;
const asRaw = (v: unknown): Raw => (v && typeof v === 'object' ? (v as Raw) : {});
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const numOf = (...vs: unknown[]): number => {
  for (const v of vs) if (typeof v === 'number' && Number.isFinite(v)) return v;
  return 0;
};

const SCHEME_LABEL: Record<string, string> = {
  aiu: 'Esquema AIU (contratos de construcción)',
  iva: 'Régimen IVA general',
  exempt: 'Sin impuestos / operación exenta',
};

const TERMS = [
  'Anticipo del 40% al firmar para compra y acopio de materiales.',
  '40% contra avance al terminar mampostería y cielos rasos.',
  '20% final a la entrega a satisfacción y firma de acta de entrega.',
];

/** Texto de vencimiento de un acuerdo (al firmar, fecha fija o días calendario). */
function agreementSchedule(it: Raw, baseIso: string): string {
  const mode = str(it.due_mode);
  if (mode === 'signing') return `Al firmar ${formatShortDate(baseIso)}`;
  if (mode === 'date') {
    const rawDate = str(it.due_date).trim();
    return parseIsoDate(rawDate) ? `Vence ${formatShortDate(rawDate)}` : '';
  }
  if (mode === 'calendar_days' || mode === 'commercial_days') {
    const days = numOf(it.calendar_days, it.commercial_days);
    if (!Number.isFinite(days) || days < 0) return '';
    const whole = Math.floor(days);
    const due = addAgreementTerm(baseIso, whole);
    const label = `${num(whole)} ${whole === 1 ? 'día' : 'días'} calendario`;
    return due ? `${label} ${formatShortDate(due)}` : label;
  }
  return '';
}

/** Acuerdos de pago guardados: descripción + porcentaje, monto y vencimiento calculado. */
function agreementTerms(raw: unknown, grandTotal: number, baseIso: string): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((entry) => {
    const it = asRaw(entry);
    const description = str(it.description).trim();
    if (!description) return [];
    const pct = numOf(it.percentage);
    const amount = round2((grandTotal * pct) / 100);
    const schedule = agreementSchedule(it, baseIso);
    const details = [`${num(pct)}%`, money(amount), schedule].filter((part) => part.length > 0);
    return [`${description} (${details.join(' · ')})`];
  });
}

/**
 * Arma el modelo de la propuesta comercial. Solo emite precios de venta: los costos internos y
 * márgenes se usan para calcular pero jamás salen en el resultado (RN-001).
 */
export function buildProposalView(budget: BudgetRow, company: CompanyIdentity) {
  const scheme = (['aiu', 'iva', 'exempt'].includes(budget.tax_scheme) ? budget.tax_scheme : 'aiu') as TaxScheme;
  let direct = 0;
  let sale = 0;

  const chapters = (budget.chapters ?? []).map((rawChapter, chapterIndex) => {
    const ch = asRaw(rawChapter);
    let chapterTotal = 0;
    const items = (Array.isArray(ch.items) ? ch.items : []).map((rawItem, itemIndex) => {
      const it = asRaw(rawItem);
      const line = calcLine({
        quantity: numOf(it.quantity),
        unitCostInternal: numOf(it.unitCostInternal, it.unit_cost_internal),
        marginPercentage: numOf(it.marginPercentage, it.margin_percentage),
      });
      direct += line.directSubtotal;
      sale += line.saleSubtotal;
      chapterTotal += line.saleSubtotal;
      return {
        code: `${chapterIndex + 1}.${itemIndex + 1}`,
        description: str(it.description),
        quantity: num(numOf(it.quantity)),
        unit: str(it.unit),
        unitPrice: money(line.unitSalePrice),
        total: money(line.saleSubtotal),
      };
    });
    return { name: str(ch.name), items, total: money(round2(chapterTotal)) };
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

  const vatLabel =
    scheme === 'exempt'
      ? 'Impuestos (IVA)'
      : scheme === 'aiu'
        ? `IVA sobre utilidad (${num(budget.vat_percentage)}%)`
        : `IVA general (${num(budget.vat_percentage)}%)`;

  const sig = budget.signature ? asRaw(budget.signature) : null;
  const sigImage = sig ? str(sig.signature_png_base64) : '';
  const baseIso = getBogotaBaseDate(sig ? str(sig.signed_at) || null : null);
  const agreements = agreementTerms(budget.payment_agreements, totals.grandTotal, baseIso);

  return {
    company,
    title: budget.title,
    clientName: budget.client_name,
    sellerName: budget.seller_name?.trim() || null,
    version: budget.version,
    issuedAt: dateLong(budget.created_at),
    schemeLabel: SCHEME_LABEL[scheme],
    chapters,
    totals: [
      { label: 'Subtotal de la obra', value: money(totals.subtotal) },
      { label: vatLabel, value: scheme === 'exempt' ? 'Exento' : money(totals.taxAmount) },
    ],
    grandTotal: money(totals.grandTotal),
    terms: agreements.length > 0 ? agreements : TERMS,
    signature:
      sig && budget.status === 'approved'
        ? {
            signerName: str(sig.signer_name),
            signerId: str(sig.signer_id_number),
            signedAt: dateTime(str(sig.signed_at)),
            // Solo imágenes en data URI: nada externo entra a la plantilla.
            image: /^data:image\/(png|jpeg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/.test(sigImage) ? sigImage : null,
          }
        : null,
  };
}
