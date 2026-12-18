import { describe, expect, it } from 'vitest';
import { computeSuggestedPrice } from './catalog-price.js';

describe('computeSuggestedPrice', () => {
  it('uses the reference cost (cents -> pesos) when there are no offers', () => {
    expect(computeSuggestedPrice([], 100000000)).toEqual({
      price: 1000000,
      source: 'reference',
    });
  });

  it('has no price when there are no offers and no reference cost', () => {
    expect(computeSuggestedPrice([], 0)).toBeNull();
  });

  it('prefers the main supplier even if it is not the cheapest', () => {
    const offers = [
      { unitPrice: 212000, isPreferred: true },
      { unitPrice: 188000, isPreferred: false },
    ];
    expect(computeSuggestedPrice(offers, 100000000)).toEqual({
      price: 212000,
      source: 'preferred',
    });
  });

  it('falls back to the cheapest offer when none is preferred', () => {
    const offers = [
      { unitPrice: 204500, isPreferred: false },
      { unitPrice: 188000, isPreferred: false },
    ];
    expect(computeSuggestedPrice(offers, 0)).toEqual({
      price: 188000,
      source: 'best',
    });
  });
});
