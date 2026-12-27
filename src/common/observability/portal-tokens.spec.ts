import { describe, expect, it, vi } from 'vitest';
import { newPortalToken } from '../../portal/portal.tokens.js';
import { ApiErrorFilter } from '../http/api-error.filter.js';
import { OBSERVE_PRIVACY, scrubPortalTokens } from './portal-tokens.js';

describe('tokens del portal fuera de logs y telemetría', () => {
  const token = newPortalToken();
  const url = `/api/v1/public/portal/${token}/photos/x`;

  it('las rutas públicas del portal no se trazan', () => {
    for (const path of [url, `/api/v1/public/portal/${token}`, `/api/v1/public/portal/${token}?a=1`])
      expect(OBSERVE_PRIVACY.http.ignore.some((re) => re.test(path))).toBe(true);
    expect(OBSERVE_PRIVACY.http.ignore.some((re) => re.test('/api/v1/budgets/1/portal-link'))).toBe(false);
  });

  it('se enmascara en textos (referer, mensajes de error)', () => {
    for (const text of [url, `https://app.example.com/portal/${token}`, `portal%2F${token}`]) {
      expect(scrubPortalTokens(text)).not.toContain(token);
      expect(OBSERVE_PRIVACY.redaction.patterns.reduce((t, re) => t.replace(re, 'x'), text)).not.toContain(token);
    }
  });

  it('el filtro de excepciones no registra el token', async () => {
    const { Logger } = await import('@nestjs/common');
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn(), headersSent: false };
    const host = { switchToHttp: () => ({ getRequest: () => ({}), getResponse: () => res }) };
    new ApiErrorFilter().catch(new Error(`boom ${url}`), host as never);
    expect(JSON.stringify(error.mock.calls)).not.toContain(token);
    expect(res.status).toHaveBeenCalledWith(500);
    error.mockRestore();
  });
});
