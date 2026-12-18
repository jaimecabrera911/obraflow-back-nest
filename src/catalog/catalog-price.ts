import type { CatalogOffer } from './catalog.types.js';

export type PriceSource = 'preferred' | 'best' | 'reference';

export interface SuggestedPrice {
  /** COP enteros, como los precios de oferta. */
  price: number;
  source: PriceSource;
}

/**
 * Precio que debe usar un presupuesto para el ítem. Prioridad:
 * 1. oferta del proveedor principal, 2. oferta más barata, 3. costo de referencia del ítem.
 * `unit_cost` se guarda en centavos y las ofertas en pesos: el resultado siempre sale en pesos.
 */
export function computeSuggestedPrice(
  offers: Pick<CatalogOffer, 'unitPrice' | 'isPreferred'>[],
  unitCostCents: number,
): SuggestedPrice | null {
  const preferred = offers.find((o) => o.isPreferred);
  if (preferred) return { price: preferred.unitPrice, source: 'preferred' };
  if (offers.length > 0)
    return {
      price: Math.min(...offers.map((o) => o.unitPrice)),
      source: 'best',
    };
  const reference = Math.round(unitCostCents / 100);
  return reference > 0 ? { price: reference, source: 'reference' } : null;
}
