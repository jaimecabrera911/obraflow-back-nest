import {
  ArgumentsHost,
  BadRequestException,
  Catch,
  ExceptionFilter,
  PayloadTooLargeException,
} from '@nestjs/common';
import type { Response } from 'express';
import { toErrorBody, validationError } from '../../common/http/api-error.js';

/**
 * Errores de la subida multipart (multer, vía FileInterceptor) -> 400 VALIDATION_ERROR con el
 * issue que daba Go. El resto de excepciones sigue al filtro global (APP_FILTER).
 */
@Catch(PayloadTooLargeException, BadRequestException)
export class SurveyPhotoUploadFilter implements ExceptionFilter {
  catch(
    exception: PayloadTooLargeException | BadRequestException,
    host: ArgumentsHost,
  ): void {
    const message =
      exception instanceof PayloadTooLargeException
        ? 'La imagen no puede superar 2 MB'
        : 'Solicitud multipart inválida';
    const error = validationError('Datos inválidos', [
      { path: 'file', message },
    ]);
    const res = host.switchToHttp().getResponse<Response>();
    if (res.headersSent) return;
    res.status(error.getStatus()).json(toErrorBody(error));
  }
}
