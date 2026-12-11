import { verifyPassword } from '../crypto/argon2.js';

/** Equivalente a commonPasswords de internal/auth/passwords.go (claves en minúsculas). */
const COMMON_PASSWORDS = new Set([
  '123456789012',
  'password1234',
  'password123!',
  'qwertyuiop12',
  'contraseña123',
  'contrasena123',
  'adminadmin12',
  'letmein12345',
  'iloveyou1234',
  'welcome12345',
]);

/** Longitud en code points (equivalente a utf8.RuneCountInString). */
export function runeCount(value: string): number {
  return Array.from(value).length;
}

/**
 * Política de contraseña (equivalente a ValidatePassword de Go, 12-128 caracteres y lista de comunes).
 * Devuelve el mensaje del primer fallo o null. El path lo pone el esquema zod que lo usa.
 */
export function validatePassword(value: string): string | null {
  const length = runeCount(value);
  if (length < 12) return 'La contraseña debe tener al menos 12 caracteres';
  if (length > 128) return 'La contraseña no puede superar 128 caracteres';
  if (COMMON_PASSWORDS.has(value.toLowerCase()))
    return 'La contraseña es demasiado común';
  return null;
}

/**
 * Compara una contraseña con un hash guardado. Un hash con formato inválido cuenta como no coincidente
 * (equivalente al `if err != nil { return false, nil }` de Go).
 */
export async function passwordMatches(
  encodedHash: string,
  password: string,
): Promise<boolean> {
  try {
    return await verifyPassword(encodedHash, password);
  } catch {
    return false;
  }
}
