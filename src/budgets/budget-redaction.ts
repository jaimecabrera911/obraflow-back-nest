import type { Budget } from './budgets.repository.js';

const round2 = (v: number): number => Math.round((v + Number.EPSILON) * 100) / 100;
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/**
 * Versión de un presupuesto para quien no tiene budgets.margins.view (RN-001: el residente no ve costos
 * internos ni márgenes). En IVA/exento el costo unitario pasa a ser el precio de venta y el margen 0: los
 * totales del cliente no cambian. En AIU el costo directo es la base contractual visible por naturaleza.
 */
export function redactBudget(budget: Budget): Budget {
  const base = { ...budget, sellerCommissionPercentage: 0 };
  if (budget.taxScheme === 'aiu') return base;
  return {
    ...base,
    chapters: budget.chapters.map((chapter) => {
      if (!chapter || typeof chapter !== 'object') return chapter;
      const ch = chapter as Record<string, unknown>;
      if (!Array.isArray(ch.items)) return ch;
      return {
        ...ch,
        items: ch.items.map((item) => {
          if (!item || typeof item !== 'object') return item;
          const it = item as Record<string, unknown>;
          const cost = num(it.unitCostInternal) || num(it.unit_cost_internal);
          const margin = num(it.marginPercentage) || num(it.margin_percentage);
          const sale = round2(cost * (1 + margin / 100));
          const { unit_cost_internal: _a, margin_percentage: _b, ...rest } = it;
          void _a;
          void _b;
          return { ...rest, unitCostInternal: sale, marginPercentage: 0 };
        }),
      };
    }),
  };
}

type Raw = Record<string, unknown>;
const isObj = (v: unknown): v is Raw => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

/**
 * Al guardar sin budgets.margins.view el cliente solo conoce precios redactados: las partidas que ya existían
 * recuperan su costo y margen reales; la comisión también. Así guardar o firmar nunca pisa datos internos.
 */
export function restoreHiddenFields<T extends { chapters: unknown[]; sellerCommissionPercentage: number }>(
  stored: Budget,
  incoming: T,
): T {
  const storedItems = new Map<string, Raw>();
  for (const ch of stored.chapters)
    if (isObj(ch) && Array.isArray(ch.items))
      for (const it of ch.items) if (isObj(it) && typeof it.id === 'string') storedItems.set(it.id, it);

  const chapters = incoming.chapters.map((ch) => {
    if (!isObj(ch) || !Array.isArray(ch.items)) return ch;
    return {
      ...ch,
      items: ch.items.map((it) => {
        if (!isObj(it) || typeof it.id !== 'string') return it;
        const old = storedItems.get(it.id);
        if (!old) return it;
        const restored: Raw = { ...it };
        for (const key of ['unitCostInternal', 'marginPercentage', 'unit_cost_internal', 'margin_percentage'])
          if (key in old) restored[key] = old[key];
          else delete restored[key];
        return restored;
      }),
    };
  });
  return { ...incoming, chapters, sellerCommissionPercentage: stored.sellerCommissionPercentage };
}
