import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiErrorFilter } from '../common/http/api-error.filter.js';
import { DatabaseService } from '../database/database.service.js';
import { AuthContext } from '../security/auth-context.js';
import { DESIGN_ID_MESSAGE } from './designs.dto.js';
import { DesignsModule } from './designs.module.js';
import { MAX_DESIGN_PHOTO_BYTES } from './design-photo-upload.js';

const DESIGN_ID = '11111111-1111-4111-8111-111111111111';
const PHOTO_ID = '22222222-2222-4222-8222-222222222222';
const auth = new AuthContext('u1', 'tenant-1', 's1', 'r1', new Set());
const JPEG = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
]);

let app: INestApplication | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

/** App de Nest con DesignsModule real; la base es un doble y el auth se inyecta a mano. */
async function start(query: ReturnType<typeof vi.fn>) {
  const moduleRef = await Test.createTestingModule({ imports: [DesignsModule] })
    .overrideProvider(DatabaseService)
    .useValue({ query, transaction: vi.fn() })
    .compile();
  const nest = moduleRef.createNestApplication<NestExpressApplication>();
  nest.use((req: { auth?: AuthContext }, _res: unknown, next: () => void) => {
    req.auth = auth;
    next();
  });
  nest.useGlobalFilters(new ApiErrorFilter({ report: vi.fn() } as never));
  await nest.init();
  app = nest;
  return nest.getHttpServer();
}

const rows = (list: unknown[], rowCount = list.length) => ({
  rows: list,
  rowCount,
});

describe('designs HTTP (DesignsModule real, DatabaseService doble)', () => {
  it('PUT con id inválido y body inválido: primero el error del id (orden de Go)', async () => {
    const server = await start(vi.fn());
    const res = await request(server).put('/designs/no-uuid').send({});
    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      statusCode: 400,
      error: 'VALIDATION_ERROR',
      message: 'Datos inválidos',
      details: [{ path: 'id', message: DESIGN_ID_MESSAGE }],
    });
  });

  it('POST con body vacío de campos: 400 con issues en español', async () => {
    const server = await start(vi.fn());
    const res = await request(server).post('/designs').send({});
    expect(res.status).toBe(400);
    expect(res.body.details).toEqual([
      {
        path: 'projectName',
        message: 'El nombre del proyecto debe tener entre 2 y 180 caracteres',
      },
      {
        path: 'clientName',
        message: 'El nombre del cliente debe tener entre 2 y 150 caracteres',
      },
    ]);
  });

  it('DELETE existente -> 204 sin cuerpo', async () => {
    const query = vi.fn().mockResolvedValueOnce(rows([], 1));
    const server = await start(query);
    const res = await request(server).delete(`/designs/${DESIGN_ID}`);
    expect(res.status).toBe(204);
    expect(res.text).toBe('');
  });

  it('subida multipart JPEG -> 201 con url; fichero demasiado grande -> 400 de Go', async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce(rows([{ exists: true }]))
      .mockResolvedValueOnce(
        rows([
          {
            id: PHOTO_ID,
            design_id: DESIGN_ID,
            content_type: 'image/jpeg',
            file_size: JPEG.length,
            created_at: '2026-12-10 09:22:31+00',
          },
        ]),
      );
    const server = await start(query);
    const ok = await request(server)
      .post(`/designs/${DESIGN_ID}/photos`)
      .attach('file', JPEG, {
        filename: 'photo.jpg',
        contentType: 'image/jpeg',
      });
    expect(ok.status).toBe(201);
    expect(ok.body.url).toBe(`/designs/${DESIGN_ID}/photos/${PHOTO_ID}/file`);
    expect(ok.body.fileSize).toBe(JPEG.length);

    const big = Buffer.concat([JPEG, Buffer.alloc(MAX_DESIGN_PHOTO_BYTES)]);
    const tooBig = await request(server)
      .post(`/designs/${DESIGN_ID}/photos`)
      .attach('file', big, { filename: 'big.jpg', contentType: 'image/jpeg' });
    expect(tooBig.status).toBe(400);
    expect(tooBig.body.details).toEqual([
      { path: 'file', message: 'La imagen no puede superar 2 MB' },
    ]);
  });

  it('POST de fotos sin multipart -> 400 "Solicitud multipart inválida"', async () => {
    const server = await start(vi.fn());
    const res = await request(server)
      .post(`/designs/${DESIGN_ID}/photos`)
      .send({ file: 'x' });
    expect(res.status).toBe(400);
    expect(res.body.details).toEqual([
      { path: 'file', message: 'Solicitud multipart inválida' },
    ]);
  });

  it('descarga de foto -> 200 con Content-Type, Cache-Control y nosniff', async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce(
        rows([{ content_type: 'image/jpeg', image_data: JPEG }]),
      );
    const server = await start(query);
    const res = await request(server).get(
      `/designs/${DESIGN_ID}/photos/${PHOTO_ID}/file`,
    );
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('image/jpeg');
    expect(res.headers['cache-control']).toBe('private, max-age=3600');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(Buffer.from(res.body)).toEqual(JPEG);
  });
});
