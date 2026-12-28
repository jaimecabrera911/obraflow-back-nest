import {
  CallHandler,
  ExecutionContext,
  Injectable,
  mixin,
  NestInterceptor,
  PayloadTooLargeException,
  type Type,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request } from 'express';
import type { Observable } from 'rxjs';
import { validationError } from '../common/http/api-error.js';
import { EXPENSE_PDF_MAX_BYTES, EXPENSE_RECEIPT_MAX_BYTES } from './costing.types.js';

export const EXPENSE_RECEIPT_FIELD = 'file';

/** Archivo subido por multer en memoria (solo las propiedades que usa el handler). */
export interface UploadedReceipt {
  buffer: Buffer;
  size: number;
  originalname: string;
}

export type ReceiptMime = 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf';

const EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
};

const JPEG_SIGNATURE = [0xff, 0xd8, 0xff];
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function startsWithBytes(data: Buffer, signature: number[]): boolean {
  return (
    data.length >= signature.length &&
    signature.every((byte, i) => data[i] === byte)
  );
}

/**
 * Tipo de contenido por firma de bytes, como http.DetectContentType de Go, para los
 * formatos admitidos (JPEG, PNG, WebP, PDF). Devuelve null si no es uno de ellos.
 */
export function detectReceiptMime(data: Buffer): ReceiptMime | null {
  if (startsWithBytes(data, JPEG_SIGNATURE)) return 'image/jpeg';
  if (startsWithBytes(data, PNG_SIGNATURE)) return 'image/png';
  if (
    data.length >= 14 &&
    data.toString('latin1', 0, 4) === 'RIFF' &&
    data.toString('latin1', 8, 12) === 'WEBP' &&
    data.toString('latin1', 12, 14) === 'VP'
  ) {
    return 'image/webp';
  }
  if (data.toString('latin1', 0, 5) === '%PDF-') return 'application/pdf';
  return null;
}

/** Las imágenes conservan su tope; multer ya corta lo que pase del de PDF. */
export function exceedsImageLimit(mime: ReceiptMime, size: number): boolean {
  return mime !== 'application/pdf' && size > EXPENSE_RECEIPT_MAX_BYTES;
}

/**
 * Nombre original sin ruta ni caracteres de control. Multer entrega los bytes UTF-8 como latin1.
 * Sin nombre utilizable devuelve `comprobante.<ext>`.
 */
export function cleanFileName(raw: string | null | undefined, contentType: string): string {
  let name = raw ?? '';
  if (Array.from(name).every((c) => c.charCodeAt(0) <= 0xff)) {
    const decoded = Buffer.from(name, 'latin1').toString('utf8');
    if (!decoded.includes('\uFFFD')) name = decoded;
  }
  const base = name.split(/[\\/]/).pop() ?? '';
  // eslint-disable-next-line no-control-regex
  const clean = Array.from(base.replace(/[\u0000-\u001f\u007f"]/g, '').trim()).slice(-200).join('');
  return clean || `comprobante.${EXTENSIONS[contentType] ?? 'bin'}`;
}

const multipartError = () =>
  validationError('Datos inválidos', [
    { path: 'file', message: 'Solicitud multipart inválida' },
  ]);

/**
 * Lee el multipart de un archivo (campo `file`, en memoria) y traduce sus errores a los de Go. Solo se
 * mapean los errores de la fase de lectura: los errores del handler (ApiError, BD) no pasan por aquí.
 */
export function createUploadInterceptor(maxBytes: number): Type<NestInterceptor> {
  const Multer = FileInterceptor(EXPENSE_RECEIPT_FIELD, { limits: { fileSize: maxBytes } });

  @Injectable()
  class UploadInterceptor implements NestInterceptor {
    private readonly multer = new Multer();

    async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
      const req = context.switchToHttp().getRequest<Request>();
      if (!req.is('multipart/form-data')) throw multipartError();

      try {
        // Solo la fase de lectura (await); los errores del handler llegan por el Observable.
        return await this.multer.intercept(context, next);
      } catch (err) {
        if (err instanceof PayloadTooLargeException) {
          throw validationError('Datos inválidos', [
            { path: 'file', message: `El archivo no puede superar ${maxBytes / (1 << 20)} MB` },
          ]);
        }
        throw multipartError();
      }
    }
  }
  return mixin(UploadInterceptor);
}

/** El comprobante admite hasta el tope mayor (PDF). */
export const ExpenseReceiptUploadInterceptor = createUploadInterceptor(EXPENSE_PDF_MAX_BYTES);
