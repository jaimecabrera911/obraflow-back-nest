import { Logger } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { RequestMeta } from '../common/http/request-meta.js';

const logger = new Logger('HTTP');

/** IP del socket. Nunca usa X-Forwarded-For (cualquier cliente lo puede falsear). */
export function socketIp(req: Request): string {
  return req.socket.remoteAddress ?? '-';
}

/** Patrón de ruta en formato chi (`/x/{id}`) o el placeholder `/…` si no hay ruta. */
function routeLabel(req: Request): string {
  const path = (req.route as { path?: unknown } | undefined)?.path;
  return typeof path === 'string' ? path.replace(/:(\w+)/g, '{$1}') : '/…';
}

/**
 * Middleware de logging por petición (equivalente a middleware.RequestLogger).
 * Genera X-Request-Id (siempre nuevo), registra `-->` al recibir y `<--` al terminar.
 * Nunca registra rutas con valores ni query strings.
 */
export function requestLogger() {
  return (req: Request, res: Response, next: NextFunction): void => {
    const start = process.hrtime.bigint();
    const requestId = randomUUID();
    (req as Request & RequestMeta).requestId = requestId;
    res.setHeader('X-Request-Id', requestId);
    const ip = socketIp(req);

    logger.log(`--> ${req.method} /…`, { ip, request_id: requestId });

    res.on('finish', () => {
      const status = res.statusCode;
      const latencyMs = Math.floor(
        Number(process.hrtime.bigint() - start) / 1e6,
      );
      const attrs = {
        status,
        latency_ms: latencyMs,
        ip,
        request_id: requestId,
      };
      const message = `<-- ${req.method} ${routeLabel(req)}`;
      if (status >= 500) logger.error(message, attrs);
      else if (status >= 400) logger.warn(message, attrs);
      else logger.log(message, attrs);
    });

    next();
  };
}
