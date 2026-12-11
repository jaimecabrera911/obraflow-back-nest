import { describe, expect, it } from 'vitest';
import { errorAttrs } from './error-reporter.js';

describe('errorAttrs (equivalente a ReportError de Go)', () => {
  it('error de PostgreSQL 42P01: sqlstate, causa y siguiente paso; sin mensaje sin trace', () => {
    const err = Object.assign(new Error('relation "x" does not exist'), {
      code: '42P01',
      detail: 'oops',
    });
    const attrs = errorAttrs(err, 'req-1', false);
    expect(attrs).toMatchObject({
      request_id: 'req-1',
      error_type: 'postgres',
      sqlstate: '42P01',
      causa: 'PostgreSQL no encuentra una tabla o vista',
    });
    expect(attrs.siguiente_paso).toBeDefined();
    expect(JSON.stringify(attrs)).not.toContain('relation');
    expect(JSON.stringify(attrs)).not.toContain('oops');
    expect(attrs).not.toHaveProperty('postgres_message');
  });

  it('con trace incluye postgres_message, detail y where', () => {
    const err = Object.assign(new Error('column missing'), {
      code: '42703',
      detail: 'query detail',
      where: 'statement',
    });
    expect(errorAttrs(err, 'req-trace', true)).toMatchObject({
      error_type: 'postgres',
      postgres_message: 'column missing',
      postgres_detail: 'query detail',
      postgres_where: 'statement',
    });
  });

  it('error genérico: error_type internal, sin detalle salvo con trace', () => {
    const err = new Error('db dsn postgres://user:pass@host/db');
    expect(errorAttrs(err, 'req-2', false)).toEqual({
      request_id: 'req-2',
      error_type: 'internal',
    });
    expect(errorAttrs(err, 'req-2', true)).toMatchObject({
      error_detail: err.message,
    });
  });

  it('un código que no es SQLSTATE no cuenta como PostgreSQL', () => {
    expect(
      errorAttrs(
        Object.assign(new Error('x'), { code: 'ECONNREFUSED' }),
        'r',
        false,
      ).error_type,
    ).toBe('internal');
  });
});
