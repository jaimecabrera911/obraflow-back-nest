import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import { requestLogger } from '../../logging/request-logger.js';
import { ApiError, toErrorBody, validationError } from './api-error.js';
import { AppRequest } from './request-meta.js';

/** Límite del cuerpo JSON: 4 MiB, como LimitReader de Go. */
export const JSON_BODY_LIMIT_BYTES = 4 * 1024 * 1024;

const BODY_PARSER_ERROR_TYPES = new Set([
  'entity.parse.failed',
  'entity.too.large',
  'encoding.unsupported',
  'charset.unsupported',
  'request.aborted',
  'request.size.invalid',
  'stream.encoding.set',
]);

/**
 * Configura la aplicación como el router de Go (orden de middlewares):
 * prefijo /api/v1, logging por petición (X-Request-Id), CORS, y parser JSON de 4 MiB que acepta
 * cualquier Content-Type. Requiere NestFactory.create con `{ rawBody: true, bodyParser: false }`.
 * Debe llamarse después de create y antes de listen/init.
 * El filtro de errores (APP_FILTER) y los guards se registran en AppModule.
 */
export function configureHttpApp(app: NestExpressApplication): void {
  app.setGlobalPrefix('api/v1');

  app.use(requestLogger());

  app.enableCors({
    origin: '*',
    methods: 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    allowedHeaders: 'Accept, Authorization, Content-Type',
    maxAge: 300,
    optionsSuccessStatus: 204,
  });

  // type: Go no mira Content-Type; multipart se deja intacto para multer (subidas de archivos).
  app.useBodyParser('json', {
    limit: JSON_BODY_LIMIT_BYTES,
    type: (req) =>
      !(req.headers['content-type'] ?? '')
        .toLowerCase()
        .startsWith('multipart/form-data'),
  });
  // Sin bytes, body-parser deja {}: lo dejamos en undefined para que ZodValidationPipe dé "Cuerpo JSON requerido".
  app.use((req: AppRequest, _res: Response, next: NextFunction) => {
    if (req.rawBody?.length === 0) req.body = undefined;
    next();
  });

  // Errores del parser (JSON inválido o > 4 MiB) -> 400 VALIDATION_ERROR, como Go.
  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    const type = (err as { type?: unknown } | null)?.type;
    if (typeof type !== 'string' || !BODY_PARSER_ERROR_TYPES.has(type))
      return next(err);
    const apiError: ApiError = validationError('Datos inválidos', [
      { path: '', message: 'JSON inválido' },
    ]);
    res.status(apiError.getStatus()).json(toErrorBody(apiError));
  });
}
