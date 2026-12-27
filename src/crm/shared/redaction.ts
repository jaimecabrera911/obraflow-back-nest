import { zero } from '../../security/margin-redaction.js';
import type { DealResponse, KanbanResponse, ListDealsResult } from '../deals/deals.types.js';
import type { QuoteResponse } from '../quotes/quotes.types.js';

export const redactDeal = (deal: DealResponse): DealResponse => zero(deal, 'estimatedValue');

export const redactDealList = (list: ListDealsResult): ListDealsResult => ({
  ...list,
  data: list.data.map(redactDeal),
});

export const redactKanban = (kanban: KanbanResponse): KanbanResponse => ({
  ...kanban,
  stages: kanban.stages.map((stage) => ({
    ...zero(stage, 'totalEstimatedValue'),
    deals: stage.deals.map(redactDeal),
  })),
});

export const redactQuote = (quote: QuoteResponse): QuoteResponse => ({
  ...zero(quote, 'subtotal', 'taxAmount', 'total'),
  items: quote.items.map((item) => zero(item, 'unitPrice', 'totalPrice')),
});
