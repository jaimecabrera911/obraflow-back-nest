import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  PayloadTooLargeException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request } from 'express';
import type { Observable } from 'rxjs';
import { validationError } from '../common/http/api-error.js';
import { EXPENSE_RECEIPT_MAX_BYTES } from './costing.types.js';

export const EXPENSE_RECEIPT_FIELD = 'file';

/** Archivo subido por multer en memoria (solo las propiedades que usa el handler). */
export interface UploadedReceipt {
  buffer: Buffer;
  size: number;
}

export type ReceiptMime = 'image/jpeg' | 'image/png' | 'image/webp';

const JPEG_SIGNATURE = [0xff, 0xd8, 0xff];
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function startsWithBytes(data: Buffer, signature: number[]): boolean {
  return (
    data.length >= signature.length &&
    signature.every((byte, i) => data[i] === byte)
  );
}

/**
 * Tipo de contenido por firma de bytes, como http.DetectContentType de Go para los tres
 * formatos admitidos (JPEG, PNG, WebP). Devuelve null si no es uno de ellos.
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
  return null;
}

const multipartError = () =>
  validationError('Datos inválidos', [
    { path: 'file', message: 'Solicitud multipart inválida' },
  ]);

/** Multer con memoria y límite de 2 MiB en el campo `file`. */
const ReceiptMulter = FileInterceptor(EXPENSE_RECEIPT_FIELD, {
  limits: { fileSize: EXPENSE_RECEIPT_MAX_BYTES },
});

/**
 * Lee el multipart del comprobante y traduce sus errores a los de Go. Solo se mapean los
 * errores de la fase de lectura: los errores del handler (ApiError, BD) no pasan por aquí.
 */
@Injectable()
export class ExpenseReceiptUploadInterceptor implements NestInterceptor {
  private readonly multer = new ReceiptMulter();

  async intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Promise<Observable<unknown>> {
    const req = context.switchToHttp().getRequest<Request>();
    if (!req.is('multipart/form-data')) throw multipartError();

    try {
      // Solo la fase de lectura (await); los errores del handler llegan por el Observable.
      return await this.multer.intercept(context, next);
    } catch (err) {
      if (err instanceof PayloadTooLargeException) {
        throw validationError('Datos inválidos', [
          { path: 'file', message: 'La imagen no puede superar 2 MB' },
        ]);
      }
      throw multipartError();
    }
  }
}
