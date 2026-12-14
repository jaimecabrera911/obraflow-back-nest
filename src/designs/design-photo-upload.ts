import {
  type CallHandler,
  type ExecutionContext,
  HttpException,
  Injectable,
  type NestInterceptor,
  PayloadTooLargeException,
} from '@nestjs/common';
import { AnyFilesInterceptor } from '@nestjs/platform-express';
import { catchError, from, mergeMap, type Observable, throwError } from 'rxjs';
import { ApiError, validationError } from '../common/http/api-error.js';

/** Tamaño máximo de una foto de diseño (2 MiB) y de un render 3D GLB (15 MiB). */
export const MAX_DESIGN_PHOTO_BYTES = 2 << 20;
export const MAX_DESIGN_GLB_BYTES = 15 << 20;

export const ALLOWED_DESIGN_PHOTO_MIME = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'model/gltf-binary',
] as const;

/** Archivo subido en memoria por multer (subconjunto de Express.Multer.File). */
export interface UploadedPhoto {
  fieldname: string;
  buffer: Buffer;
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/**
 * Detección de tipo por contenido, como http.DetectContentType de Go para JPEG, PNG y WebP.
 * Devuelve "application/octet-stream" si no es una imagen permitida.
 */
export function sniffImageMime(data: Uint8Array): string {
  if (
    data.length >= 3 &&
    data[0] === 0xff &&
    data[1] === 0xd8 &&
    data[2] === 0xff
  )
    return 'image/jpeg';
  if (
    data.length >= PNG_SIGNATURE.length &&
    PNG_SIGNATURE.every((byte, i) => data[i] === byte)
  )
    return 'image/png';
  if (
    data.length >= 14 &&
    ascii(data, 0, 4) === 'RIFF' &&
    ascii(data, 8, 12) === 'WEBP' &&
    ascii(data, 12, 14) === 'VP'
  )
    return 'image/webp';
  if (data.length >= 4 && ascii(data, 0, 4) === 'glTF')
    return 'model/gltf-binary';
  return 'application/octet-stream';
}

function ascii(data: Uint8Array, from: number, to: number): string {
  return String.fromCharCode(...data.subarray(from, to));
}

/**
 * Interceptor de multer (memoria, campo libre, límite 2 MiB). Traduce sus errores a los de Go:
 * tamaño -> "La imagen no puede superar 2 MB"; resto -> "Solicitud multipart inválida".
 * Los errores de la app (ApiError) pasan sin tocar.
 */
@Injectable()
export class DesignPhotoUploadInterceptor implements NestInterceptor {
  private readonly upload = new (AnyFilesInterceptor({
    limits: { fileSize: MAX_DESIGN_GLB_BYTES },
  }))() as NestInterceptor;

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    return from(Promise.resolve(this.upload.intercept(context, next))).pipe(
      mergeMap((stream) => stream),
      catchError((err: unknown) => throwError(() => mapUploadError(err))),
    );
  }
}

function mapUploadError(err: unknown): unknown {
  if (err instanceof ApiError) return err;
  if (err instanceof PayloadTooLargeException)
    return validationError('Datos inválidos', [
      { path: 'file', message: 'La imagen no puede superar 2 MB' },
    ]);
  if (err instanceof HttpException)
    return validationError('Datos inválidos', [
      { path: 'file', message: 'Solicitud multipart inválida' },
    ]);
  return err;
}
