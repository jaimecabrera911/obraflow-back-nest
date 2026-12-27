import { Reflector } from '@nestjs/core';
import { describe, expect, it } from 'vitest';
import { PortalPublicController } from '../portal/portal-public.controller.js';
import { RateLimitGuard } from './rate-limit.guard.js';
import { RateLimitService } from './rate-limit.service.js';

const context = (handler: unknown) =>
  ({
    switchToHttp: () => ({ getRequest: () => ({ headers: {}, socket: { remoteAddress: '1.1.1.1' } }) }),
    getHandler: () => handler,
    getClass: () => PortalPublicController,
  }) as never;

describe('límites del portal', () => {
  it('un portal con 100 fotos carga sin chocar con el límite global', () => {
    const guard = new RateLimitGuard(new Reflector(), new RateLimitService());
    const { view, photo } = PortalPublicController.prototype;
    for (let i = 0; i < 2; i++) expect(guard.canActivate(context(view))).toBe(true);
    for (let i = 0; i < 200; i++) expect(guard.canActivate(context(photo))).toBe(true);
  });

  it('el portal tiene su propio tope', () => {
    const guard = new RateLimitGuard(new Reflector(), new RateLimitService());
    const { view } = PortalPublicController.prototype;
    for (let i = 0; i < 60; i++) guard.canActivate(context(view));
    expect(() => guard.canActivate(context(view))).toThrow('Too Many Requests');
  });
});
