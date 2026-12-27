import { zero } from '../security/margin-redaction.js';
import type { ChangeOrder, CostingChapter, ProjectCosting } from './costing.types.js';

/** Sin márgenes no se ve el presupuesto de la sección; el gasto registrado sí (lo captura el residente). */
export function redactChapter(chapter: CostingChapter): CostingChapter {
  return {
    ...zero(chapter, 'baseCost', 'changeOrdersCost', 'currentBudget', 'variance', 'utilizationPct'),
    status: 'normal',
  };
}

/** El motivo del rechazo es texto libre del cliente y puede citar precios de venta. */
export function redactChangeOrder(co: ChangeOrder): ChangeOrder {
  const { rejectionComment: _hidden, ...rest } = zero(co, 'costAmount', 'saleAmount');
  return rest;
}

export function redactCosting(costing: ProjectCosting): ProjectCosting {
  return {
    ...costing,
    chapters: costing.chapters.map(redactChapter),
    changeOrders: costing.changeOrders.map(redactChangeOrder),
    summary: zero(costing.summary, 'totalBudget', 'remaining', 'utilizationPct'),
  };
}
