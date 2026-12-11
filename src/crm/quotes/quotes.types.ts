/** Unidades válidas de partida (internal/crm/quotes.go, QuoteUnits). */
export const QUOTE_UNITS: ReadonlySet<string> = new Set([
  'm2',
  'm3',
  'kg',
  'ml',
  'pza',
  'glb',
  'ton',
  'dia',
  'mes',
]);

/** Transiciones permitidas (allowedQuoteTransitions). Un estado sin entrada no tiene transiciones. */
export const ALLOWED_QUOTE_TRANSITIONS: Readonly<
  Record<string, readonly string[]>
> = {
  draft: ['sent'],
  sent: ['approved', 'rejected'],
  approved: [],
  rejected: [],
};

/** Partida tal como se recibe (dinero en centavos, cantidad base x100). */
export interface QuoteItemInput {
  category: string;
  description: string;
  unit: string;
  quantity: number;
  unitPrice: number;
}

export interface PricedQuoteItem extends QuoteItemInput {
  position: number;
  totalPrice: number;
}

export interface QuoteItemResponse {
  id: string;
  position: number;
  category: string;
  description: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
}

export interface QuoteResponse {
  id: string;
  dealId: string;
  code: string;
  status: string;
  currency: string;
  taxRate: number;
  subtotal: number;
  taxAmount: number;
  total: number;
  validUntil: string | null;
  notes: string | null;
  items: QuoteItemResponse[];
  createdAt: string;
  updatedAt: string;
}

/** Cabecera ya calculada. `validUntil` es la fecha UTC ya normalizada (RFC3339Nano) o null. */
export interface QuoteHeader {
  code: string;
  currency: string;
  taxRate: number;
  subtotal: number;
  taxAmount: number;
  total: number;
  validUntil: string | null;
  notes: string | null;
}

export interface CreateQuoteInput {
  code: string;
  currency?: string | null;
  taxRate?: number | null;
  validUntil?: string | null;
  notes?: string | null;
  items: QuoteItemInput[];
}

/** PATCH: undefined = no tocar, null = poner NULL, valor = valor. */
export interface UpdateQuoteInput {
  code?: string;
  currency?: string;
  taxRate?: number;
  validUntil?: string | null;
  notes?: string | null;
  items?: QuoteItemInput[];
}
