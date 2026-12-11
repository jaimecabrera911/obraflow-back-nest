import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from './argon2.js';

// Hashes generados por internal/crypto.HashPassword (Go 1.25) con los mismos parámetros.
const GO_HASH_SECRETO =
  '$argon2id$v=19$m=19456,t=2,p=1$WIlqN1hDJIgcr+91XnbKog$zk6gWE07rUhtiKtJ08GkiIjYIogc0AOkLprhknL+FZ4';
const GO_HASH_UNICODE =
  '$argon2id$v=19$m=19456,t=2,p=1$lDunWTEnhTeutVu8dbZ3AQ$lZhGgJ5wBLrlZ4b7CV/nLTe4CiUjjpEUza2BhU++2Fg';

describe('argon2', () => {
  it('genera un hash PHC con los parámetros de Go', async () => {
    const hash = await hashPassword('obraflow-2026-segura');
    expect(hash).toMatch(
      /^\$argon2id\$v=19\$m=19456,t=2,p=1\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{43}$/,
    );
    expect(await verifyPassword(hash, 'obraflow-2026-segura')).toBe(true);
    expect(await verifyPassword(hash, 'wrong-password-here')).toBe(false);
  });

  it('usa un salt distinto en cada hash', async () => {
    expect(await hashPassword('igual')).not.toBe(await hashPassword('igual'));
  });

  it('verifica hashes generados por Go (interoperabilidad)', async () => {
    expect(await verifyPassword(GO_HASH_SECRETO, 'secreto')).toBe(true);
    expect(await verifyPassword(GO_HASH_SECRETO, 'otro')).toBe(false);
    expect(await verifyPassword(GO_HASH_UNICODE, 'ñandú-contraseña')).toBe(
      true,
    );
  });

  it('rechaza formatos de hash no soportados', async () => {
    await expect(verifyPassword('$bcrypt$x$y', 'a')).rejects.toThrow(
      'unsupported hash format',
    );
    await expect(
      verifyPassword(
        '$argon2id$v=16$m=19456,t=2,p=1$WIlqN1hDJIgcr+91XnbKog$zk6gWE07rUhtiKtJ08GkiIjYIogc0AOkLprhknL+FZ4',
        'a',
      ),
    ).rejects.toThrow('incompatible argon2 version');
  });
});
