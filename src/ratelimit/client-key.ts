import type { Request } from 'express';
import type { RateLimitKey } from './rate-limit.decorator.js';

const header = (req: Request, name: string): string | undefined => {
  const value = req.headers[name];
  return Array.isArray(value) ? value[0] : value;
};

/**
 * IP del cliente (equivalente a ratelimit.ClientIP de Go + chi RealIP):
 * X-Forwarded-For (primer valor) -> True-Client-IP -> X-Real-IP -> IP del socket.
 */
export function clientIp(req: Request): string {
  const xff = header(req, 'x-forwarded-for');
  if (xff) {
    const first = xff.split(',')[0].trim();
    if (first) return first;
  }
  const trueClientIp = header(req, 'true-client-ip');
  if (trueClientIp) return trueClientIp;
  const realIp = header(req, 'x-real-ip');
  if (realIp) return realIp;
  return req.socket.remoteAddress ?? 'unknown';
}

/** Email del cuerpo ya parseado (normalizado), o la IP. Equivalente a EmailOrIPKey. */
export function emailOrIpKey(req: Request): string {
  const body = req.body as { email?: unknown } | undefined;
  if (body && typeof body === 'object' && typeof body.email === 'string') {
    const email = body.email.trim().toLowerCase();
    if (email) return email;
  }
  return clientIp(req);
}

/** `tenant:<tid>` leído del payload del Bearer sin verificar firma, o la IP. Equivalente a TenantOrIPKey. */
export function tenantOrIpKey(req: Request): string {
  const auth = header(req, 'authorization') ?? '';
  if (auth.startsWith('Bearer ')) {
    const parts = auth.slice('Bearer '.length).split('.');
    if (parts.length === 3) {
      try {
        const claims = JSON.parse(
          Buffer.from(parts[1], 'base64url').toString('utf8'),
        ) as { tid?: unknown };
        if (typeof claims.tid === 'string' && claims.tid !== '')
          return `tenant:${claims.tid}`;
      } catch {
        // payload no decodificable: se usa la IP
      }
    }
  }
  return clientIp(req);
}

export function rateLimitKeyOf(key: RateLimitKey, req: Request): string {
  switch (key) {
    case 'ip':
      return clientIp(req);
    case 'emailOrIp':
      return emailOrIpKey(req);
    case 'tenantOrIp':
      return tenantOrIpKey(req);
  }
}
