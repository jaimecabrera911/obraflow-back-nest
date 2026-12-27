/** Cálculos puros de cobros: contrato derivado, hitos, FIFO y estados. */
import { calcClientTotals, calcLine, round2, type TaxScheme } from '../documents/budget-math.js';
import {
  addAgreementTerm,
  getBogotaBaseDate,
  parseIsoDate,
} from '../documents/calendar-days.js';
import type {
  MilestoneStatus,
  MilestoneView,
  PaymentsBudgetRow,
  PaymentsCalcResult,
  PaymentForCalc,
} from './payments.types.js';

export const CHANGE_ORDERS_MILESTONE_ID = 'change_orders';

type Raw = Record<string, unknown>;
type DueMode = 'none' | 'signing' | 'date' | 'calendar_days';

interface DefaultAgreement {
  id: string;
  description: string;
  percentage: number;
  due_mode: DueMode;
}

export const DEFAULT_PAYMENT_AGREEMENTS: readonly DefaultAgreement[] = [
  {
    id: 'pa_anticipo',
    description: 'Anticipo al firmar para compra y acopio de materiales',
    percentage: 40,
    due_mode: 'signing',
  },
  {
    id: 'pa_avance',
    description: 'Contra avance al terminar mampostería y cielos rasos',
    percentage: 40,
    due_mode: 'none',
  },
  {
    id: 'pa_entrega',
    description: 'A la entrega a satisfacción y firma de acta de entrega',
    percentage: 20,
    due_mode: 'none',
  },
];

const asRaw = (v: unknown): Raw => (v && typeof v === 'object' ? (v as Raw) : {});
const num = (v: unknown): number => {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '') {
    const parsed = Number(v);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
};
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

interface ResolvedAgreement {
  id: string;
  description: string;
  percentage: number;
  dueMode: DueMode;
  dueDate: string | null;
}

/**
 * Valor contratado: venta (con AIU/IVA) de la propuesta aprobada más el valor de venta de las órdenes de
 * cambio aprobadas. Sin propuesta aprobada solo cuentan las órdenes de cambio.
 */
export function contractTotalFromBudget(
  budget: PaymentsBudgetRow | null,
  changeOrdersTotal = 0,
): { total: number; hasBudget: boolean } {
  if (!budget || (budget.status !== 'approved' && budget.status !== 'frozen')) {
    return { total: round2(changeOrdersTotal), hasBudget: false };
  }

  let directCost = 0;
  let saleSubtotal = 0;
  const chapters = Array.isArray(budget.chapters) ? budget.chapters : [];
  for (const rawChapter of chapters) {
    const chapter = asRaw(rawChapter);
    const items = Array.isArray(chapter.items) ? chapter.items : [];
    for (const rawItem of items) {
      const item = asRaw(rawItem);
      const line = calcLine({
        quantity: num(item.quantity),
        unitCostInternal: num(item.unitCostInternal ?? item.unit_cost_internal),
        marginPercentage: num(item.marginPercentage ?? item.margin_percentage),
      });
      directCost += line.directSubtotal;
      saleSubtotal += line.saleSubtotal;
    }
  }

  const scheme = (['aiu', 'iva', 'exempt'].includes(budget.tax_scheme)
    ? budget.tax_scheme
    : 'aiu') as TaxScheme;
  const totals = calcClientTotals({
    taxScheme: scheme,
    directCost,
    saleSubtotal,
    adminPercentage: num(budget.admin_percentage),
    contingencyPercentage: num(budget.contingency_percentage),
    utilityPercentage: num(budget.utility_percentage),
    vatPercentage: num(budget.vat_percentage),
  });
  return { total: round2(round2(totals.grandTotal) + changeOrdersTotal), hasBudget: true };
}

function normalizeDueMode(raw: string): DueMode {
  if (raw === 'commercial_days') return 'calendar_days';
  if (raw === 'signing' || raw === 'date' || raw === 'calendar_days') return raw;
  return 'none';
}

/** Acuerdos del presupuesto normalizados (+ fallback 40/40/20) con su fecha de vencimiento resuelta. */
export function resolveAgreements(
  budget: PaymentsBudgetRow | null,
  now: Date = new Date(),
): { agreements: ResolvedAgreement[]; usedDefaults: boolean } {
  const signature = budget?.signature ? asRaw(budget.signature) : null;
  const baseIso = getBogotaBaseDate(signature ? str(signature.signed_at) || null : null, now);

  const rawList = budget && Array.isArray(budget.payment_agreements) ? budget.payment_agreements : [];
  const parsed = rawList.flatMap((entry, index) => {
    const it = asRaw(entry);
    const description = str(it.description).trim();
    const percentage = num(it.percentage);
    if (!description || percentage <= 0) return [];
    const dueMode = normalizeDueMode(str(it.due_mode));
    let dueDate: string | null = null;
    if (dueMode === 'signing') dueDate = baseIso;
    else if (dueMode === 'date') {
      const rawDate = str(it.due_date).trim();
      dueDate = parseIsoDate(rawDate) ? rawDate : null;
    } else if (dueMode === 'calendar_days') {
      const days = num(it.calendar_days ?? it.commercial_days);
      if (Number.isFinite(days) && days >= 0) dueDate = addAgreementTerm(baseIso, days);
    }
    return [
      {
        id: str(it.id).trim() || `pa_${index + 1}`,
        description,
        percentage,
        dueMode,
        dueDate,
      },
    ];
  });

  if (parsed.length > 0) return { agreements: parsed, usedDefaults: false };

  return {
    usedDefaults: true,
    agreements: DEFAULT_PAYMENT_AGREEMENTS.map((a) => ({
      id: a.id,
      description: a.description,
      percentage: a.percentage,
      dueMode: a.due_mode,
      dueDate: a.due_mode === 'signing' ? baseIso : null,
    })),
  };
}

function buildMilestoneBases(agreements: ResolvedAgreement[], contractTotal: number) {
  const amounts = agreements.map((a) => round2((contractTotal * a.percentage) / 100));
  const totalPct = agreements.reduce((acc, a) => acc + a.percentage, 0);
  if (agreements.length > 0 && Math.abs(totalPct - 100) < 0.01) {
    const sum = round2(amounts.reduce((acc, value) => acc + value, 0));
    amounts[amounts.length - 1] = round2(amounts[amounts.length - 1] + (contractTotal - sum));
  }
  return agreements.map((a, index) => ({
    id: a.id,
    description: a.description,
    percentage: a.percentage,
    expectedAmount: Math.max(0, amounts[index]),
    dueDate: a.dueDate,
    dueMode: a.dueMode,
    order: index,
  }));
}

/**
 * Calcula el estado de cobro de una obra: hitos con FIFO sobre abonos activos,
 * saldos, vencidos y saldo a favor.
 */
export function computeProjectPayments(
  budget: PaymentsBudgetRow | null,
  payments: PaymentForCalc[],
  now: Date = new Date(),
  changeOrdersTotal = 0,
): PaymentsCalcResult {
  const todayIso = getBogotaBaseDate(null, now);
  const { total: baseTotal, hasBudget } = contractTotalFromBudget(budget);
  const additions = round2(changeOrdersTotal);
  const contractTotal = round2(baseTotal + additions);
  const { agreements, usedDefaults } = resolveAgreements(budget, now);
  // Los acuerdos firmados se calculan sobre la propuesta; las órdenes de cambio son un hito aparte.
  const bases = buildMilestoneBases(agreements, baseTotal);
  if (additions > 0) {
    bases.push({
      id: CHANGE_ORDERS_MILESTONE_ID,
      description: 'Órdenes de cambio aprobadas',
      percentage: baseTotal > 0 ? round2((additions / baseTotal) * 100) : 100,
      expectedAmount: additions,
      dueDate: null,
      dueMode: 'none',
      order: bases.length,
    });
  }

  const active = payments
    .filter((p) => !p.voidedAt && Number.isFinite(p.amount) && p.amount > 0)
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        (a.createdAt ?? '').localeCompare(b.createdAt ?? '') ||
        a.id.localeCompare(b.id),
    );
  const totalPaid = round2(active.reduce((acc, p) => acc + p.amount, 0));

  const paidBy = new Map<string, number>();
  for (const milestone of bases) paidBy.set(milestone.id, 0);

  const fifo = [...bases].sort((a, b) => {
    if (a.dueDate && b.dueDate) return a.dueDate.localeCompare(b.dueDate) || a.order - b.order;
    if (a.dueDate) return -1;
    if (b.dueDate) return 1;
    return a.order - b.order;
  });

  for (const payment of active) {
    let remaining = round2(payment.amount);
    for (const milestone of fifo) {
      if (remaining <= 0) break;
      const paid = paidBy.get(milestone.id) ?? 0;
      const capacity = round2(milestone.expectedAmount - paid);
      if (capacity <= 0) continue;
      const allocation = Math.min(remaining, capacity);
      paidBy.set(milestone.id, round2(paid + allocation));
      remaining = round2(remaining - allocation);
    }
  }

  const milestones: MilestoneView[] = bases.map((base) => {
    const paidAmount = round2(paidBy.get(base.id) ?? 0);
    const balance = round2(Math.max(0, base.expectedAmount - paidAmount));
    let status: MilestoneStatus;
    if (base.expectedAmount > 0 && balance <= 0) status = 'collected';
    else if (base.dueDate && base.dueDate < todayIso && balance > 0) status = 'overdue';
    else if (paidAmount > 0) status = 'partial';
    else status = 'pending';
    return { ...base, paidAmount, balance, status };
  });

  const overdueMilestones = milestones.filter((m) => m.status === 'overdue');
  const overdueAmount = round2(overdueMilestones.reduce((acc, m) => acc + m.balance, 0));
  const pendingBalance = round2(Math.max(0, contractTotal - totalPaid));
  const creditBalance = round2(Math.max(0, totalPaid - contractTotal));
  const progressPercentage =
    contractTotal > 0 ? Math.min(100, round2((totalPaid / contractTotal) * 100)) : 0;
  const nextDueDate =
    milestones
      .filter((m) => m.balance > 0 && m.dueDate)
      .map((m) => m.dueDate as string)
      .sort()[0] ?? null;

  return {
    contractTotal,
    changeOrdersTotal: additions,
    totalPaid,
    pendingBalance,
    overdueAmount,
    creditBalance,
    progressPercentage,
    milestones,
    nextDueDate,
    overdueCount: overdueMilestones.length,
    hasBudget,
    usedDefaults,
    todayIso,
  };
}
