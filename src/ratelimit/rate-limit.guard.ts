import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { ApiError } from '../common/http/api-error.js';
import { clientIp, rateLimitKeyOf } from './client-key.js';
import { RATE_LIMIT_KEY, RateLimitRule } from './rate-limit.decorator.js';
import { RateLimitService } from './rate-limit.service.js';

const GLOBAL_LIMIT = 100;
const GLOBAL_WINDOW_MS = 60_000;

/**
 * Guard global (APP_GUARD) que aplica:
 * 1. El límite global de Go: 100 peticiones por minuto y IP, en todas las rutas.
 * 2. Los límites de la ruta declarados con @RateLimit.
 * Responde 429 RATE_LIMITED "Too Many Requests". Debe registrarse ANTES que SecurityGuard.
 */
@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly limiter: RateLimitService,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();

    const rules = this.reflector.getAllAndMerge<RateLimitRule[]>(
      RATE_LIMIT_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (
      !rules?.some((rule) => rule.replacesGlobal) &&
      !this.limiter.allow(
        `global:${clientIp(req)}`,
        GLOBAL_LIMIT,
        GLOBAL_WINDOW_MS,
      )
    )
      throw this.limited();

    for (const rule of rules) {
      if (
        !this.limiter.allow(
          `${rule.scope}:${rateLimitKeyOf(rule.key, req)}`,
          rule.limit,
          rule.windowMs,
        )
      ) {
        throw this.limited();
      }
    }
    return true;
  }

  private limited(): ApiError {
    return new ApiError(429, 'RATE_LIMITED', 'Too Many Requests');
  }
}
