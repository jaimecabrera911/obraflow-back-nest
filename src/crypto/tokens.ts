import { createHash, randomBytes } from 'node:crypto';

/** SHA-256 en hexadecimal minúsculas (equivalente a crypto.SHA256 de Go). */
export function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

/** 32 bytes aleatorios en base64url y su SHA-256 hex. Guarda solo el hash en BD. */
export function createOpaqueToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: sha256Hex(token) };
}
