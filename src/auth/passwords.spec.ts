import { describe, expect, it } from 'vitest';
import { hashPassword } from '../crypto/argon2.js';
import { passwordMatches, validatePassword } from './passwords.js';

// Port de TestValidatePassword (internal/auth/service_test.go).
describe('validatePassword', () => {
  it('rechaza contraseñas de menos de 12 caracteres', () => {
    expect(validatePassword('short')).toBe(
      'La contraseña debe tener al menos 12 caracteres',
    );
  });

  it('rechaza contraseñas de más de 128 caracteres', () => {
    expect(validatePassword('a'.repeat(129))).toBe(
      'La contraseña no puede superar 128 caracteres',
    );
  });

  it('rechaza contraseñas comunes, sin distinguir mayúsculas', () => {
    expect(validatePassword('123456789012')).toBe(
      'La contraseña es demasiado común',
    );
    expect(validatePassword('PASSWORD123!')).toBe(
      'La contraseña es demasiado común',
    );
  });

  it('acepta una contraseña válida', () => {
    expect(validatePassword('obraflow-2026-segura')).toBeNull();
  });

  it('cuenta caracteres, no bytes: 12 caracteres acentuados son válidos', () => {
    expect(validatePassword('ñandúñandúñ')).toBe(
      'La contraseña debe tener al menos 12 caracteres',
    );
    expect(validatePassword('ñandúñandúñ1')).toBeNull();
  });
});

describe('passwordMatches', () => {
  it('compara contra un hash Argon2id y devuelve false si no coincide', async () => {
    const hash = await hashPassword('obraflow-2026-segura');
    await expect(passwordMatches(hash, 'obraflow-2026-segura')).resolves.toBe(
      true,
    );
    await expect(passwordMatches(hash, 'otra-contraseña-larga')).resolves.toBe(
      false,
    );
  });

  it('un hash con formato inválido cuenta como no coincidente', async () => {
    await expect(passwordMatches('no-es-un-hash', 'x')).resolves.toBe(false);
  });
});
