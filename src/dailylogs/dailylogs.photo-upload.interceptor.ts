import {
  CallHandler,
  ExecutionContext,
  HttpException,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request } from 'express';
import type { Observable } from 'rxjs';
import { validationError } from '../common/http/api-error.js';
import { MAX_DAILY_LOG_PHOTO_BYTES } from './dailylogs.validation.js';

const MultipartFileInterceptor = FileInterceptor('file', {
  limits: { fileSize: MAX_DAILY_LOG_PHOTO_BYTES },
});

const invalidMultipart = () =>
  validationError('Datos inválidos', [
    { path: 'file', message: 'Solicitud multipart inválida' },
  ]);

/**
 * Lee el campo `file` en memoria (multer) con los mensajes de Go. Nest convierte el error de
 * tamaño de multer en 413 y el resto en 400; aquí se traducen a VALIDATION_ERROR del dominio,
 * porque el filtro global responde 500 a cualquier excepción que no sea ApiError.
 */
@Injectable()
export class DailyLogPhotoInterceptor implements NestInterceptor {
  private readonly upload: NestInterceptor = new MultipartFileInterceptor();

  async intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Promise<Observable<unknown>> {
    const req = context.switchToHttp().getRequest<Request>();
    const contentType = req.headers['content-type'] ?? '';
    if (!contentType.toLowerCase().startsWith('multipart/form-data'))
      throw invalidMultipart();

    try {
      return await this.upload.intercept(context, next);
    } catch (err) {
      if (err instanceof HttpException && err.getStatus() === 413) {
        throw validationError('Datos inválidos', [
          { path: 'file', message: 'La imagen no puede superar 2 MB' },
        ]);
      }
      throw invalidMultipart();
    }
  }
}
