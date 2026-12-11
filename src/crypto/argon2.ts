import {
  argon2 as argon2Callback,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import { promisify } from 'node:util';

// Mismos parámetros que internal/crypto/argon2.go (compatibles con los hashes ya guardados).
const MEMORY_KIB = 19456; // 19 MiB
const TIME_COST = 2;
const PARALLELISM = 1;
const SALT_LENGTH = 16;
const KEY_LENGTH = 32;
const ARGON2_VERSION = 0x13; // 19

const argon2 = promisify(argon2Callback);

function deriveKey(
  password: string,
  salt: Buffer,
  passes: number,
  memory: number,
  parallelism: number,
  tagLength: number,
): Promise<Buffer> {
  return argon2('argon2id', {
    message: Buffer.from(password, 'utf8'),
    nonce: salt,
    passes,
    memory,
    parallelism,
    tagLength,
  }) as Promise<Buffer>;
}

const rawB64 = (buf: Buffer): string =>
  buf.toString('base64').replace(/=+$/, '');

/** Hash Argon2id en formato PHC, idéntico al de Go: `$argon2id$v=19$m=19456,t=2,p=1$salt$hash`. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_LENGTH);
  const hash = await deriveKey(
    password,
    salt,
    TIME_COST,
    MEMORY_KIB,
    PARALLELISM,
    KEY_LENGTH,
  );
  return `$argon2id$v=${ARGON2_VERSION}$m=${MEMORY_KIB},t=${TIME_COST},p=${PARALLELISM}$${rawB64(salt)}$${rawB64(hash)}`;
}

/**
 * Comprueba una contraseña contra un hash PHC de Argon2id. Devuelve false si no coincide.
 * Lanza Error si el formato del hash no es válido (equivalente al error de Go).
 */
export async function verifyPassword(
  encodedHash: string,
  password: string,
): Promise<boolean> {
  const parts = encodedHash.split('$');
  if (parts.length !== 6 || parts[1] !== 'argon2id')
    throw new Error('unsupported hash format');

  const versionMatch = /^v=(\d+)$/.exec(parts[2]);
  if (!versionMatch || Number(versionMatch[1]) !== ARGON2_VERSION)
    throw new Error('incompatible argon2 version');

  let memory = 0;
  let iterations = 0;
  let parallelism = 0;
  for (const param of parts[3].split(',')) {
    const [key, value] = param.split('=');
    if (value === undefined || !/^\d+$/.test(value))
      throw new Error('invalid argon2 param value');
    const n = Number(value);
    if (n > 0xffffffff) throw new Error('invalid argon2 param value');
    if (key === 'm') memory = n;
    else if (key === 't') iterations = n;
    else if (key === 'p') parallelism = n % 256; // uint8 como en Go
  }

  const salt = Buffer.from(parts[4], 'base64');
  const expected = Buffer.from(parts[5], 'base64');
  const computed = await deriveKey(
    password,
    salt,
    iterations,
    memory,
    parallelism,
    expected.length,
  );

  return (
    computed.length === expected.length && timingSafeEqual(computed, expected)
  );
}
