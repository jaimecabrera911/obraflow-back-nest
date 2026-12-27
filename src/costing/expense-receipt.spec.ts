import {
  Controller,
  INestApplication,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ApiErrorFilter } from '../common/http/api-error.filter.js';
import { EXPENSE_PDF_MAX_BYTES, EXPENSE_RECEIPT_MAX_BYTES } from './costing.types.js';
import {
  cleanFileName,
  detectReceiptMime,
  exceedsImageLimit,
  ExpenseReceiptUploadInterceptor,
  type UploadedReceipt,
} from './expense-receipt.js';

const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);
const JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const WEBP_BYTES = Buffer.from('RIFF\x00\x00\x00\x00WEBPVP8 ', 'latin1');

/** Ruta de prueba: solo ejercita el interceptor, sin el resto de la app. */
@Controller('probe')
class ReceiptProbeController {
  @Post('receipt')
  @UseInterceptors(ExpenseReceiptUploadInterceptor)
  upload(@UploadedFile() file: UploadedReceipt | undefined) {
    return {
      size: file?.size ?? null,
      mime: file ? detectReceiptMime(file.buffer) : null,
    };
  }
}

describe('detectReceiptMime', () => {
  it('reconoce JPEG, PNG y WebP por firma', () => {
    expect(detectReceiptMime(JPEG_BYTES)).toBe('image/jpeg');
    expect(detectReceiptMime(PNG_BYTES)).toBe('image/png');
    expect(detectReceiptMime(WEBP_BYTES)).toBe('image/webp');
  });

  it('reconoce PDF y le aplica un tope distinto al de las imágenes', () => {
    expect(detectReceiptMime(Buffer.from('%PDF-1.7'))).toBe('application/pdf');
    expect(exceedsImageLimit('image/jpeg', EXPENSE_RECEIPT_MAX_BYTES + 1)).toBe(true);
    expect(exceedsImageLimit('application/pdf', EXPENSE_RECEIPT_MAX_BYTES + 1)).toBe(false);
  });

  it('limpia el nombre original y recupera los acentos', () => {
    const latin1 = Buffer.from('../x/remisión "1".pdf', 'utf8').toString('latin1');
    expect(cleanFileName(latin1, 'application/pdf')).toBe('remisión 1.pdf');
    expect(cleanFileName('', 'image/png')).toBe('comprobante.png');
  });

  it('rechaza otros formatos y datos truncados', () => {
    expect(detectReceiptMime(Buffer.from('GIF89a'))).toBeNull();
    expect(detectReceiptMime(Buffer.from(' %PDF-1.4'))).toBeNull();
    expect(
      detectReceiptMime(Buffer.from('RIFF\x00\x00\x00\x00WAVE', 'latin1')),
    ).toBeNull();
    expect(detectReceiptMime(Buffer.from([0xff, 0xd8]))).toBeNull();
  });
});

describe('ExpenseReceiptUploadInterceptor', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [ReceiptProbeController],
    }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalFilters(new ApiErrorFilter());
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('pasa el archivo en memoria al handler', async () => {
    const res = await request(app.getHttpServer())
      .post('/probe/receipt')
      .attach('file', PNG_BYTES, {
        filename: 'factura.png',
        contentType: 'image/png',
      });

    expect(res.status).toBe(201);
    expect(res.body).toEqual({ size: PNG_BYTES.length, mime: 'image/png' });
  });

  it('responde 400 si el archivo supera el tope de 10 MB', async () => {
    const res = await request(app.getHttpServer())
      .post('/probe/receipt')
      .attach('file', Buffer.alloc(EXPENSE_PDF_MAX_BYTES + 1), {
        filename: 'grande.jpg',
        contentType: 'image/jpeg',
      });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      statusCode: 400,
      error: 'VALIDATION_ERROR',
      message: 'Datos inválidos',
      details: [{ path: 'file', message: 'El archivo no puede superar 10 MB' }],
    });
  });

  it('responde 400 si la petición no es multipart', async () => {
    const res = await request(app.getHttpServer())
      .post('/probe/receipt')
      .send({ file: 'x' });

    expect(res.status).toBe(400);
    expect(res.body.details).toEqual([
      { path: 'file', message: 'Solicitud multipart inválida' },
    ]);
  });

  it('responde 400 si el multipart está mal formado', async () => {
    const res = await request(app.getHttpServer())
      .post('/probe/receipt')
      .set('Content-Type', 'multipart/form-data')
      .send('sin límite');

    expect(res.status).toBe(400);
    expect(res.body.details).toEqual([
      { path: 'file', message: 'Solicitud multipart inválida' },
    ]);
  });
});
