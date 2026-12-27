import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { scrubPortalTokens } from '../observability/portal-tokens.js';
import { ApiError, toErrorBody } from './api-error.js';
import { RequestMeta } from './request-meta.js';

const logger = new Logger('Exceptions');

/**
 * Filtro global (APP_FILTER). Escribe el envelope de Go:
 * ApiError -> su status y código; 404 de ruta -> NOT_FOUND "Cannot METHOD path";
 * cualquier otro error -> 500 INTERNAL_ERROR "Error interno" y log sin detalle en production.
 */
@Catch()
export class ApiErrorFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const req = ctx.getRequest<Request & RequestMeta>();
    const res = ctx.getResponse<Response>();

    let apiError: ApiError;
    if (exception instanceof ApiError) {
      apiError = exception;
    } else if (
      exception instanceof HttpException &&
      exception.getStatus() === 404
    ) {
      // Ruta completa sin query string (r.URL.Path en Go).
      apiError = new ApiError(
        404,
        'NOT_FOUND',
        `Cannot ${req.method} ${req.originalUrl.split('?')[0]}`,
      );
    } else if (exception instanceof HttpException) {
      apiError = new ApiError(
        exception.getStatus(),
        'HTTP_ERROR',
        exception.message,
      );
    } else {
      logger.error(scrubPortalTokens(exception instanceof Error ? (exception.stack ?? exception.message) : String(exception)));
      apiError = new ApiError(500, 'INTERNAL_ERROR', 'Error interno');
    }

    if (res.headersSent) return;
    res.status(apiError.getStatus()).json(toErrorBody(apiError));
  }
}
