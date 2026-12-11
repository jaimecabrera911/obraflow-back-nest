import type { Request } from 'express';
import { describe, expect, it } from 'vitest';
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
  it('clientIp usa el primer X-Forwarded-For, luego True-Client-IP, X-Real-IP y el socket', () => {
    expect(
      clientIp(
        fakeReq({ headers: { 'x-forwarded-for': '203.0.113.9, 10.0.0.1' } }),
      ),
    ).toBe('203.0.113.9');
    expect(
      clientIp(fakeReq({ headers: { 'true-client-ip': '198.51.100.2' } })),
    ).toBe('198.51.100.2');
    expect(
      clientIp(fakeReq({ headers: { 'x-real-ip': '198.51.100.3' } })),
    ).toBe('198.51.100.3');
    expect(clientIp(fakeReq({ remote: '198.51.100.7' }))).toBe('198.51.100.7');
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
