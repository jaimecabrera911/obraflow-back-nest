import type { Request } from 'express';
import type { RateLimitKey } from './rate-limit.decorator.js';

const header = (req: Request, name: string): string | undefined => {
  const value = req.headers[name];
  return Array.isArray(value) ? value[0] : value;
};

/** Proxies de confianza delante de la API (TRUSTED_PROXY_HOPS). 0 = no se cree ningún encabezado. */
export function trustedProxyHops(value = process.env.TRUSTED_PROXY_HOPS): number {
  const hops = Number(value ?? 0);
  return Number.isInteger(hops) && hops > 0 ? hops : 0;
}

/**
 * IP del cliente. Cada proxy de confianza agrega una entrada al final de X-Forwarded-For, así que la IP real es
 * la n-ésima desde la derecha; lo que esté a su izquierda lo escribió el cliente y se ignora.
 */
export function clientIp(req: Request): string {
  const hops = trustedProxyHops();
  if (hops > 0) {
    const chain = (header(req, 'x-forwarded-for') ?? '')
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean);
    if (chain.length >= hops) return chain[chain.length - hops];
  }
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
