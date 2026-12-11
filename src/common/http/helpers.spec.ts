import { describe, expect, it } from 'vitest';
import { ApiError } from './api-error.js';
import {
  escapeLike,
  isForeignKeyViolation,
  isUniqueViolation,
  isoUtc,
  paginationMeta,
  parseUuid,
  validateEmail,
} from './helpers.js';

describe('paginationMeta', () => {
  it('calcula totalPages = ceil(total/limit) y 0 sin total o límite', () => {
    expect(paginationMeta(2, 10, 21)).toEqual({
      page: 2,
      limit: 10,
      total: 21,
      totalPages: 3,
    });
    expect(paginationMeta(1, 10, 0).totalPages).toBe(0);
    expect(paginationMeta(1, 0, 5).totalPages).toBe(0);
  });
});

describe('escapeLike', () => {
  it('escapa \\, % y _', () => {
    expect(escapeLike('50%_a\\b')).toBe('50\\%\\_a\\\\b');
    expect(escapeLike('normal')).toBe('normal');
  });
});

describe('isUniqueViolation / isForeignKeyViolation', () => {
  it('reconocen SQLSTATE 23505 y 23503', () => {
    expect(isUniqueViolation({ code: '23505' })).toBe(true);
    expect(isUniqueViolation({ code: '23503' })).toBe(false);
    expect(isForeignKeyViolation({ code: '23503' })).toBe(true);
    expect(isForeignKeyViolation(new Error('x'))).toBe(false);
    expect(isUniqueViolation(null)).toBe(false);
  });
});

describe('parseUuid', () => {
  const msg = 'El id no es válido';

  it('acepta formato canónico con espacios y lo devuelve en minúsculas', () => {
    expect(parseUuid('  F47AC10B-58CC-4372-A567-0E02B2C3D479 ', msg)).toBe(
      'f47ac10b-58cc-4372-a567-0e02b2c3d479',
    );
  });

  it('acepta 32 hex sin guiones, llaves y urn:uuid:', () => {
    expect(parseUuid('f47ac10b58cc4372a5670e02b2c3d479', msg)).toBe(
      'f47ac10b-58cc-4372-a567-0e02b2c3d479',
    );
    expect(parseUuid('{f47ac10b-58cc-4372-a567-0e02b2c3d479}', msg)).toBe(
      'f47ac10b-58cc-4372-a567-0e02b2c3d479',
    );
    expect(
      parseUuid('urn:uuid:f47ac10b-58cc-4372-a567-0e02b2c3d479', msg),
    ).toBe('f47ac10b-58cc-4372-a567-0e02b2c3d479');
  });

  it('rechaza valores no UUID con 400 VALIDATION_ERROR en path id', () => {
    for (const bad of [
      '',
      'no-es-uuid',
      'f47ac10b-58cc-4372-a567-0e02b2c3d47',
      'zzzzzzzz58cc4372a5670e02b2c3d479',
    ]) {
      let error: unknown;
      try {
        parseUuid(bad, msg);
      } catch (e) {
        error = e;
      }
      expect(error).toBeInstanceOf(ApiError);
      const apiError = error as ApiError;
      expect(apiError.getStatus()).toBe(400);
      expect(apiError.code).toBe('VALIDATION_ERROR');
      expect(apiError.details).toEqual([{ path: 'id', message: msg }]);
    }
  });
});

describe('validateEmail', () => {
  it('normaliza (trim + minúsculas) y acepta direcciones válidas', () => {
    expect(validateEmail('  ANA@Acme.COM ')).toBe('ana@acme.com');
    expect(validateEmail('a.b+c@sub.dominio.co')).toBe('a.b+c@sub.dominio.co');
  });

  it('rechaza direcciones inválidas', () => {
    for (const bad of [
      '',
      'not-an-email',
      'ana@acme',
      'ana@.acme.com',
      'ana@acme.com.',
      'Ana <ana@acme.com>',
      '@acme.com',
    ]) {
      expect(validateEmail(bad)).toBeNull();
    }
  });
});

describe('isoUtc', () => {
  it('convierte timestamps crudos de PostgreSQL al formato RFC3339Nano de Go', () => {
    expect(isoUtc('2026-12-10 09:22:31.123456+00')).toBe(
      '2026-12-10T09:22:31.123456Z',
    );
    expect(isoUtc('2026-12-10 09:22:31+00')).toBe('2026-12-10T09:22:31Z');
    expect(isoUtc('2026-12-10 09:22:31.100000+00')).toBe(
      '2026-12-10T09:22:31.1Z',
    );
    expect(isoUtc('2026-12-10 09:22:31.000000+00')).toBe(
      '2026-12-10T09:22:31Z',
    );
  });

  it('sin zona se trata como UTC', () => {
    expect(isoUtc('2026-12-10 09:22:31.5')).toBe('2026-12-10T09:22:31.5Z');
  });

  it('convierte offsets a UTC', () => {
    expect(isoUtc('2026-12-10 10:00:00+01')).toBe('2026-12-10T09:00:00Z');
    expect(isoUtc('2026-12-10 01:30:00-05:30')).toBe('2026-12-10T07:00:00Z');
    expect(isoUtc('2026-12-10T09:22:31Z')).toBe('2026-12-10T09:22:31Z');
  });

  it('fecha pura pasa a medianoche UTC', () => {
    expect(isoUtc('2026-12-10')).toBe('2026-12-10T00:00:00Z');
  });

  it('acepta Date y devuelve null para null/undefined', () => {
    expect(isoUtc(new Date('2026-12-10T09:22:31.123Z'))).toBe(
      '2026-12-10T09:22:31.123Z',
    );
    expect(isoUtc(new Date('2026-12-10T09:22:31.000Z'))).toBe(
      '2026-12-10T09:22:31Z',
    );
    expect(isoUtc(null)).toBeNull();
    expect(isoUtc(undefined)).toBeNull();
  });
});
