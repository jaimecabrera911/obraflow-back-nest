import { describe, expect, it } from 'vitest';
import { invalidKeys, loadConfig } from './config.js';

const base: Record<string, string> = {
  DATABASE_URL: 'postgres://user:pass@localhost:5432/obraflow',
  APP_URL: 'http://localhost:3000/',
  JWT_SECRET: '12345678901234567890123456789012',
};
const lookupOf = (env: Record<string, string>) => (key: string) => env[key];
const withEnv = (extra: Record<string, string>) => ({ ...base, ...extra });

describe('loadConfig', () => {
  it('aplica valores por defecto y normaliza APP_URL', () => {
    const cfg = loadConfig(lookupOf(base));
    expect(cfg.port).toBe(3000);
    expect(cfg.jwtAccessTtl).toBe(900);
    expect(cfg.mailTransport).toBe('file');
    expect(cfg.appUrl).toBe('http://localhost:3000');
    expect(cfg.defaultCurrency).toBe('COP');
    expect(cfg.appEnv).toBe('development');
  });

  it('rechaza un JWT_SECRET corto', () => {
    expect(() =>
      loadConfig(lookupOf(withEnv({ JWT_SECRET: 'short' }))),
    ).toThrow('JWT_SECRET must be at least 32 characters');
  });

  it('mide JWT_SECRET en bytes como Go', () => {
    // 16 caracteres "ñ" = 32 bytes UTF-8: válido para Go (len en bytes)
    expect(() =>
      loadConfig(lookupOf(withEnv({ JWT_SECRET: 'ñ'.repeat(16) }))),
    ).not.toThrow();
    // 15 caracteres "ñ" = 30 bytes: inválido
    expect(() =>
      loadConfig(lookupOf(withEnv({ JWT_SECRET: 'ñ'.repeat(15) }))),
    ).toThrow('JWT_SECRET must be at least 32 characters');
  });

  it('exige SMTP_URL cuando MAIL_TRANSPORT=smtp', () => {
    expect(() =>
      loadConfig(lookupOf(withEnv({ MAIL_TRANSPORT: 'smtp' }))),
    ).toThrow('SMTP_URL is required when MAIL_TRANSPORT=smtp');
  });

  it('rechaza DEFAULT_CURRENCY inválida y solo señala esa clave', () => {
    let error: unknown;
    try {
      loadConfig(lookupOf(withEnv({ DEFAULT_CURRENCY: 'COPES' })));
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(Error);
    expect(invalidKeys(error)).toEqual(['DEFAULT_CURRENCY']);
  });

  it('deriva appEnv solo de NODE_ENV (APP_ENV ya no existe)', () => {
    expect(loadConfig(lookupOf(withEnv({ NODE_ENV: 'production' }))).appEnv).toBe(
      'production',
    );
    expect(loadConfig(lookupOf(withEnv({ NODE_ENV: 'test' }))).appEnv).toBe(
      'development',
    );
    expect(
      loadConfig(lookupOf(withEnv({ NODE_ENV: 'development' }))).appEnv,
    ).toBe('development');
  });

  it('LOG_VERBOSE ya no existe', () => {
    expect(
      loadConfig(lookupOf(withEnv({ LOG_VERBOSE: 'TRUE' }))),
    ).not.toHaveProperty('logVerbose');
  });

  it('LOG_TRACE ya no existe', () => {
    expect(
      loadConfig(lookupOf(withEnv({ LOG_TRACE: 'true' }))),
    ).not.toHaveProperty('logTrace');
  });

  it('rechaza PORT no positivo y valores vacíos cuentan como ausentes', () => {
    expect(() => loadConfig(lookupOf(withEnv({ PORT: '0' })))).toThrow(
      'PORT must be a positive integer',
    );
    expect(loadConfig(lookupOf(withEnv({ PORT: '' }))).port).toBe(3000);
  });

  it('reporta todas las claves inválidas sin incluir valores secretos en las claves', () => {
    let error: unknown;
    try {
      loadConfig(lookupOf({ JWT_SECRET: 'corto-secreto', APP_URL: 'no-url' }));
    } catch (e) {
      error = e;
    }
    expect(invalidKeys(error)).toEqual([
      'DATABASE_URL',
      'APP_URL',
      'JWT_SECRET',
    ]);
    expect(invalidKeys(new Error('otro'))).toEqual([]);
    expect(invalidKeys(undefined)).toEqual([]);
  });
});
