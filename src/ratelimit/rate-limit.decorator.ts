import { SetMetadata } from '@nestjs/common';

/**
 * Clave de identidad del límite:
 * - `ip`: IP del cliente (ClientIP de Go).
 * - `emailOrIp`: email normalizado del cuerpo JSON, o IP si no hay email (EmailOrIPKey).
 * - `tenantOrIp`: tid del JWT sin verificar firma, o IP (TenantOrIPKey).
 */
export type RateLimitKey = 'ip' | 'emailOrIp' | 'tenantOrIp';

export interface RateLimitRule {
  /** Nombre del límite; forma parte de la clave del contador (igual que el name de Go). */
  scope: string;
  limit: number;
  windowMs: number;
  key: RateLimitKey;
  /** La ruta usa solo sus propios límites: el global por IP no cuenta ni la frena. */
  replacesGlobal?: boolean;
}

export const RATE_LIMIT_KEY = 'ratelimit:rules';

/**
 * Límite propio de la ruta, aplicado por RateLimitGuard ANTES de la seguridad y de los pipes.
 * Varias reglas: `@RateLimit({...}, {...})`. Ejemplo: login por IP y por email.
 */
export const RateLimit = (...rules: RateLimitRule[]) =>
  SetMetadata(RATE_LIMIT_KEY, rules);
