import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { AppConfig } from '../config/config.js';
import { JwtManager, TokenExpiredError, TokenInvalidError } from './jwt.js';

const SECRET = '12345678901234567890123456789012';
const config = { jwtSecret: SECRET, jwtAccessTtl: 900 } as AppConfig;
const manager = new JwtManager(config);

// Generados por crypto.NewJWTManager(...).Sign("u-1","t-1","s-1") en Go, con TTL de 10 años.
const GO_VALID_TOKEN =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ0aWQiOiJ0LTEiLCJzaWQiOiJzLTEiLCJpc3MiOiJvYnJhZmxvdyIsInN1YiI6InUtMSIsImF1ZCI6WyJvYnJhZmxvdyJdLCJleHAiOjIxMTIyNzU1MjIsImlhdCI6MTc5NjkxNTUyMn0.JriYZe7Wrwiy_j3ZO946kKhcFkf67sCGdpflAghDEEg';
// Generado en Go con exp una hora en el pasado (firma válida).
const GO_EXPIRED_TOKEN =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ0aWQiOiJ0LTEiLCJzaWQiOiJzLTEiLCJpc3MiOiJvYnJhZmxvdyIsInN1YiI6InUtMSIsImF1ZCI6WyJvYnJhZmxvdyJdLCJleHAiOjE3OTY5MTE5MjIsImlhdCI6MTc5NjkwODMyMn0.0kMKr5Pu3uddFU3WOM2X_X4r7TO8ciLxHBrWO6A38aE';

const b64url = (value: object | string) =>
  Buffer.from(
    typeof value === 'string' ? value : JSON.stringify(value),
  ).toString('base64url');

/** Firma HS256 manual con el secreto indicado (para casos de token manipulado). */
function signHs256(payload: object, secret = SECRET): string {
  const head = b64url({ alg: 'HS256', typ: 'JWT' });
  const body = b64url(payload);
  const sig = createHmac('sha256', secret)
    .update(`${head}.${body}`)
    .digest('base64url');
  return `${head}.${body}.${sig}`;
}

const now = () => Math.floor(Date.now() / 1000);
const claims = (extra: object = {}) => ({
  sub: 'u-1',
  tid: 't-1',
  sid: 's-1',
  iss: 'obraflow',
  aud: 'obraflow',
  iat: now(),
  exp: now() + 600,
  ...extra,
});

describe('JwtManager', () => {
  it('firma y verifica un token propio', () => {
    const token = manager.sign('u-1', 't-1', 's-1');
    expect(manager.verify(token)).toEqual({
      userId: 'u-1',
      tenantId: 't-1',
      sessionId: 's-1',
    });
  });

  it('verifica un token firmado por Go', () => {
    expect(manager.verify(GO_VALID_TOKEN)).toEqual({
      userId: 'u-1',
      tenantId: 't-1',
      sessionId: 's-1',
    });
  });

  it('distingue token caducado de token inválido', () => {
    expect(() => manager.verify(GO_EXPIRED_TOKEN)).toThrow(TokenExpiredError);
    expect(() => manager.verify('bad.token.value')).toThrow(TokenInvalidError);
  });

  it('rechaza firma con otro secreto', () => {
    const forged = signHs256(
      claims(),
      'otro-secreto-de-prueba-de-32-caracteres!!',
    );
    expect(() => manager.verify(forged)).toThrow(TokenInvalidError);
  });

  it('rechaza alg distinto de HS256 (none)', () => {
    const none = `${b64url({ alg: 'none', typ: 'JWT' })}.${b64url(claims())}.`;
    expect(() => manager.verify(none)).toThrow(TokenInvalidError);
  });

  it('rechaza iss o aud incorrectos', () => {
    expect(() => manager.verify(signHs256(claims({ iss: 'otro' })))).toThrow(
      TokenInvalidError,
    );
    expect(() => manager.verify(signHs256(claims({ aud: 'otro' })))).toThrow(
      TokenInvalidError,
    );
  });

  it('rechaza sub o tid vacíos', () => {
    expect(() => manager.verify(signHs256(claims({ sub: '' })))).toThrow(
      TokenInvalidError,
    );
    expect(() => manager.verify(signHs256(claims({ tid: '' })))).toThrow(
      TokenInvalidError,
    );
  });
});
