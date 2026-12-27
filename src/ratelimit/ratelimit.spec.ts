import type { Request } from 'express';
import { describe, expect, it, vi } from 'vitest';
import {
  clientIp,
  emailOrIpKey,
  rateLimitKeyOf,
  tenantOrIpKey,
} from './client-key.js';
import { RateLimitService } from './rate-limit.service.js';

function fakeReq(
  init: {
    headers?: Record<string, string>;
    body?: unknown;
    remote?: string;
  } = {},
): Request {
  return {
    headers: init.headers ?? {},
    body: init.body,
    socket: { remoteAddress: init.remote ?? '127.0.0.1' },
  } as unknown as Request;
}

describe('RateLimitService', () => {
  it('permite hasta el límite y luego bloquea hasta que termine la ventana', () => {
    const limiter = new RateLimitService();
    for (let i = 0; i < 3; i++)
      expect(limiter.allow('k1', 3, 60_000, 0)).toBe(true);
    expect(limiter.allow('k1', 3, 60_000, 1)).toBe(false);
    expect(limiter.allow('k2', 3, 60_000, 1)).toBe(true);
    expect(limiter.allow('k1', 3, 60_000, 60_000)).toBe(true);
  });
});

describe('claves de rate limit (ClientIP, EmailOrIPKey, TenantOrIPKey)', () => {
  it('clientIp ignora los encabezados si no hay proxies de confianza', () => {
    const spoofed: Record<string, string>[] = [
      { 'x-forwarded-for': '203.0.113.9, 10.0.0.1' },
      { 'true-client-ip': '198.51.100.2' },
      { 'x-real-ip': '198.51.100.3' },
    ];
    for (const headers of spoofed)
      expect(clientIp(fakeReq({ headers, remote: '198.51.100.7' }))).toBe('198.51.100.7');
  });

  it('clientIp toma la n-ésima entrada desde la derecha según TRUSTED_PROXY_HOPS', () => {
    const req = fakeReq({ headers: { 'x-forwarded-for': '6.6.6.6, 203.0.113.9, 10.0.0.1' }, remote: '10.0.0.2' });
    vi.stubEnv('TRUSTED_PROXY_HOPS', '1');
    expect(clientIp(req)).toBe('10.0.0.1');
    vi.stubEnv('TRUSTED_PROXY_HOPS', '2');
    expect(clientIp(req)).toBe('203.0.113.9');
    vi.stubEnv('TRUSTED_PROXY_HOPS', '9');
    expect(clientIp(req)).toBe('10.0.0.2');
    vi.unstubAllEnvs();
  });

  it('emailOrIpKey normaliza el email del cuerpo; sin email usa la IP', () => {
    expect(emailOrIpKey(fakeReq({ body: { email: '  Ana@Acme.com ' } }))).toBe(
      'ana@acme.com',
    );
    expect(
      emailOrIpKey(fakeReq({ body: { email: '' }, remote: '10.1.1.1' })),
    ).toBe('10.1.1.1');
    expect(emailOrIpKey(fakeReq({ body: undefined, remote: '10.1.1.2' }))).toBe(
      '10.1.1.2',
    );
  });

  it('tenantOrIpKey lee tid del payload del Bearer (sin verificar firma)', () => {
    // payload {"tid":"tenant-123"}
    const headers = {
      authorization: 'Bearer hdr.eyJ0aWQiOiJ0ZW5hbnQtMTIzIn0.sig',
    };
    expect(tenantOrIpKey(fakeReq({ headers }))).toBe('tenant:tenant-123');
    expect(
      rateLimitKeyOf(
        'tenantOrIp',
        fakeReq({ headers: { authorization: 'bearer x' }, remote: '1.2.3.4' }),
      ),
    ).toBe('1.2.3.4');
  });
});
