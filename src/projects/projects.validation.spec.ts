import { describe, expect, it } from 'vitest';
import {
  ConvertDealBody,
  CreateDirectProjectBody,
  parseRfc3339,
} from './projects.validation.js';

describe('parseRfc3339 (time.Parse(RFC3339Nano) de Go)', () => {
  it('accepts UTC instants with and without fractions', () => {
    expect(parseRfc3339('2027-01-15T00:00:00.000Z')?.toISOString()).toBe(
      '2027-01-15T00:00:00.000Z',
    );
    expect(parseRfc3339('2027-01-15T00:00:00Z')?.toISOString()).toBe(
      '2027-01-15T00:00:00.000Z',
    );
  });

  it('converts offsets to UTC', () => {
    expect(parseRfc3339('2027-01-15T05:00:00+05:00')?.toISOString()).toBe(
      '2027-01-15T00:00:00.000Z',
    );
  });

  it('rejects dates without time, missing zone, invalid calendar days and lowercase separators', () => {
    expect(parseRfc3339('2027-01-15')).toBeNull();
    expect(parseRfc3339('2027-01-15T00:00:00')).toBeNull();
    expect(parseRfc3339('2027-02-30T00:00:00Z')).toBeNull();
    expect(parseRfc3339('2027-01-15t00:00:00z')).toBeNull();
  });

  it('accepts leap days only in leap years', () => {
    expect(parseRfc3339('2028-02-29T00:00:00Z')).not.toBeNull();
    expect(parseRfc3339('2027-02-29T00:00:00Z')).toBeNull();
  });
});

describe('cuerpos zod con semántica de httpx.DecodeJSON', () => {
  it('reports any type error as one JSON inválido issue with empty path', () => {
    const result = ConvertDealBody.safeParse({ projectCode: 5 });
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.error.issues).toEqual([
      expect.objectContaining({ path: [], message: 'JSON inválido' }),
    ]);
  });

  it('treats missing and null string fields as empty strings, like Go zero values', () => {
    const parsed = CreateDirectProjectBody.parse({ name: null });
    expect(parsed.name).toBe('');
    expect(parsed.address).toBe('');
    expect(parsed.budgetId).toBeUndefined();
  });

  it('keeps unknown fields out of the parsed body (non-strict decode)', () => {
    const parsed = CreateDirectProjectBody.parse({ name: 'Obra', extra: true });
    expect(parsed).not.toHaveProperty('extra');
  });
});
