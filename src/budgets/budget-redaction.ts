import type { Budget } from './budgets.repository.js';

/** Campos de una partida que son costo o margen: se guardan y se restauran. */
const HIDDEN_ITEM_KEYS = ['unitCostInternal', 'marginPercentage', 'unit_cost_internal', 'margin_percentage'];
const PRICE_ALIASES = ['unitSalePrice', 'unitPrice', 'totalPrice', 'saleSubtotal', 'directSubtotal'];

/**
 * Versión de un presupuesto para quien no tiene budgets.margins.view (RN-001): costos, márgenes, precios de
 * venta, porcentajes A.I.U. y comisión viajan en 0 en cualquier esquema tributario. Cantidades, partidas,
 * IVA y acuerdos de pago (porcentajes, sin importes) se conservan.
 */
export function redactBudget(budget: Budget): Budget {
  // El comentario del cliente es texto libre y puede citar precios de venta.
  const { changeRequestComment: _hidden, ...visible } = budget;
  return {
    ...visible,
    adminPercentage: 0,
    contingencyPercentage: 0,
    utilityPercentage: 0,
    sellerCommissionPercentage: 0,
    chapters: budget.chapters.map((chapter) => {
      if (!isObj(chapter) || !Array.isArray(chapter.items)) return chapter;
      return {
        ...chapter,
        items: chapter.items.map((item) => {
          if (!isObj(item)) return item;
          const out: Raw = { ...item, unitCostInternal: 0, marginPercentage: 0 };
          for (const key of ['unit_cost_internal', 'margin_percentage', ...PRICE_ALIASES]) delete out[key];
          return out;
        }),
      };
    }),
  };
}

type Raw = Record<string, unknown>;
const isObj = (v: unknown): v is Raw => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

type Restorable = Pick<
  Budget,
  'chapters' | 'sellerCommissionPercentage' | 'adminPercentage' | 'contingencyPercentage' | 'utilityPercentage'
>;

/**
 * Al guardar sin budgets.margins.view el cliente solo conoce datos redactados: las partidas que ya existían
 * recuperan su costo y margen reales; los porcentajes y la comisión también. Guardar o firmar no pisa datos.
 */
export function restoreHiddenFields<T extends Restorable>(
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
        for (const key of HIDDEN_ITEM_KEYS)
          if (key in old) restored[key] = old[key];
          else delete restored[key];
        return restored;
      }),
    };
  });
  return {
    ...incoming,
    chapters,
    adminPercentage: stored.adminPercentage,
    contingencyPercentage: stored.contingencyPercentage,
    utilityPercentage: stored.utilityPercentage,
    sellerCommissionPercentage: stored.sellerCommissionPercentage,
  };
}
