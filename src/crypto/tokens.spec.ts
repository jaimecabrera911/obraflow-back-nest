import { describe, expect, it } from 'vitest';
import { createOpaqueToken, sha256Hex } from './tokens.js';

describe('tokens', () => {
  it('sha256Hex devuelve el digest hex en minúsculas', () => {
    expect(sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  it('createOpaqueToken devuelve 32 bytes base64url y su SHA-256', () => {
    const first = createOpaqueToken();
    const second = createOpaqueToken();
    expect(first.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(first.hash).toBe(sha256Hex(first.token));
    expect(first.token).not.toBe(second.token);
    expect(first.hash).not.toBe(second.hash);
  });
});
