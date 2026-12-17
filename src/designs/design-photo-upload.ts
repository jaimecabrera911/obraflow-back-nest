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

/** Tamaño máximo de una imagen de diseño (2 MiB) y de cualquier otro archivo (25 MiB). */
export const MAX_DESIGN_PHOTO_BYTES = 2 << 20;
export const MAX_DESIGN_FILE_BYTES = 25 << 20;

export const XLSX_MIME =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export const DOCX_MIME =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/** Planos y archivos de un espacio: imágenes, PDF, Excel, Word, video y render 3D (GLB). */
export const ALLOWED_DESIGN_PHOTO_MIME = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'model/gltf-binary',
  'application/pdf',
  XLSX_MIME,
  DOCX_MIME,
  'application/vnd.ms-excel',
  'application/msword',
  'video/mp4',
  'video/quicktime',
  'video/webm',
] as const;

/** Archivo subido en memoria por multer (subconjunto de Express.Multer.File). */
export interface UploadedPhoto {
  fieldname: string;
  originalname?: string;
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

const OLE_SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];

/**
 * Tipo por contenido para cualquier archivo permitido. Imágenes y GLB por firma; PDF, video y
 * Office por firma + extensión (OOXML es un ZIP y .doc/.xls comparten contenedor OLE).
 */
export function sniffDesignFileMime(
  data: Uint8Array,
  fileName = '',
): string {
  const image = sniffImageMime(data);
  if (image !== 'application/octet-stream') return image;
  const ext = fileName.toLowerCase().split('.').pop() ?? '';
  if (data.length >= 5 && ascii(data, 0, 5) === '%PDF-') return 'application/pdf';
  if (data.length >= 4 && data[0] === 0x50 && data[1] === 0x4b && data[2] === 0x03 && data[3] === 0x04) {
    if (ext === 'xlsx') return XLSX_MIME;
    if (ext === 'docx') return DOCX_MIME;
    return 'application/octet-stream';
  }
  if (data.length >= 8 && OLE_SIGNATURE.every((byte, i) => data[i] === byte)) {
    if (ext === 'xls') return 'application/vnd.ms-excel';
    if (ext === 'doc') return 'application/msword';
    return 'application/octet-stream';
  }
  if (data.length >= 12 && ascii(data, 4, 8) === 'ftyp') {
    return ascii(data, 8, 12) === 'qt  ' ? 'video/quicktime' : 'video/mp4';
  }
  if (data.length >= 4 && data[0] === 0x1a && data[1] === 0x45 && data[2] === 0xdf && data[3] === 0xa3)
    return 'video/webm';
  return 'application/octet-stream';
}

function ascii(data: Uint8Array, from: number, to: number): string {
  return String.fromCharCode(...data.subarray(from, to));
}

/**
 * Interceptor de multer (memoria, campo libre, límite 2 MiB). Traduce sus errores a los de Go:
 * tamaño -> "El archivo no puede superar 25 MB"; resto -> "Solicitud multipart inválida".
 * Los errores de la app (ApiError) pasan sin tocar.
 */
@Injectable()
export class DesignPhotoUploadInterceptor implements NestInterceptor {
  private readonly upload = new (AnyFilesInterceptor({
    limits: { fileSize: MAX_DESIGN_FILE_BYTES },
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
      { path: 'file', message: 'El archivo no puede superar 25 MB' },
    ]);
  if (err instanceof HttpException)
    return validationError('Datos inválidos', [
      { path: 'file', message: 'Solicitud multipart inválida' },
    ]);
  return err;
}
