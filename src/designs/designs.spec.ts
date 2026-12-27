import { StreamableFile } from '@nestjs/common';
import type { Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../common/http/api-error.js';
import { DatabaseService } from '../database/database.service.js';
import { AuthContext } from '../security/auth-context.js';
import {
  DOCX_MIME,
  XLSX_MIME,
  sniffDesignFileMime,
  sniffImageMime,
} from './design-photo-upload.js';
import { DesignsController } from './designs.controller.js';
import {
  DESIGN_ID_MESSAGE,
  DesignCreatePipes,
  DesignUpdatePipes,
  ListDesignsQuery,
} from './designs.dto.js';
import { DesignsRepository } from './designs.repository.js';
import { DesignsService } from './designs.service.js';
import { ZodValidationPipe } from '../common/validation/zod-validation.pipe.js';

const DESIGN_ID = '11111111-1111-4111-8111-111111111111';
const DEAL_ID = 'f7a8b9c0-1d2e-4f3a-8b4c-5d6e7f8a9b0c';
const PHOTO_ID = '22222222-2222-4222-8222-222222222222';
const TENANT = 'tenant-1';
const auth = new AuthContext('u1', TENANT, 's1', 'r1', new Set(['budgets.margins.view']));

const JPEG = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
]);

function fakeDb() {
  const query = vi.fn();
  const txQuery = vi.fn();
  const transaction = vi.fn(
    async (fn: (tx: { query: typeof txQuery }) => Promise<unknown>) =>
      fn({ query: txQuery }),
  );
  const db = { query, transaction } as unknown as DatabaseService;
  return { db, query };
}

/** Resultado de pg: filas y rowCount. */
const rows = (list: unknown[], rowCount = list.length) =>
  ({ rows: list, rowCount }) as never;

function build(db: DatabaseService) {
  const service = new DesignsService(new DesignsRepository(db));
  return new DesignsController(service);
}

function designRow(overrides: Record<string, unknown> = {}) {
  return {
    id: DESIGN_ID,
    lead_id: DEAL_ID,
    deal_id: DEAL_ID,
    project_name: 'Diseño Cocina - Mariana',
    client_name: 'Mariana Silva',
    client_phone: '',
    client_address: '',
    active_version_id: 'ver_12345678_v1',
    versions: [],
    created_at: '2026-12-10 09:22:31.123456+00',
    updated_at: '2026-12-10 09:22:31+00',
    ...overrides,
  };
}

const photoRow = {
  id: PHOTO_ID,
  design_id: DESIGN_ID,
  content_type: 'image/jpeg',
  file_size: JPEG.length,
  created_at: '2026-12-10 09:22:31+00',
};

type Pipe = { transform(value: unknown): unknown };
const runPipes = (pipes: readonly Pipe[], value: unknown) =>
  pipes.reduce((v, pipe) => pipe.transform(v), value);

async function errorOf(fn: () => unknown): Promise<ApiError> {
  try {
    await fn();
  } catch (e) {
    return e as ApiError;
  }
  throw new Error('se esperaba un error');
}

function photoFile(fieldname: string, buffer: Buffer) {
  return { fieldname, buffer };
}

describe('designs: validación del body (zod en español y orden de issues de Go)', () => {
  it('creación con nombres cortos: 400 con los mismos issues y mensajes que Go', async () => {
    const error = await errorOf(() =>
      runPipes(DesignCreatePipes, { projectName: 'A', clientName: '' }),
    );
    expect(error).toBeInstanceOf(ApiError);
    expect(error.getStatus()).toBe(400);
    expect(error.code).toBe('VALIDATION_ERROR');
    expect(error.details).toEqual([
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

  it('un campo con tipo incorrecto responde "JSON inválido" con path vacío (DecodeJSON de Go)', async () => {
    const error = await errorOf(() =>
      runPipes(DesignCreatePipes, { projectName: 5, clientName: 'Ana Lopez' }),
    );
    expect(error.details).toEqual([{ path: '', message: 'JSON inválido' }]);
  });

  it('id inválido en POST da issue "id"; en PUT el id se ignora como en Go', async () => {
    const raw = { id: 'no-uuid', projectName: 'Cocina', clientName: 'Mariana' };
    const error = await errorOf(() => runPipes(DesignCreatePipes, raw));
    expect(error.details).toEqual([{ path: 'id', message: DESIGN_ID_MESSAGE }]);
    expect(() => runPipes(DesignUpdatePipes, raw)).not.toThrow();
  });

  it('leadId que no es UUID se guarda como leadRef sin dealId', () => {
    const input = runPipes(DesignCreatePipes, {
      leadId: '  LEAD-7  ',
      projectName: 'Cocina',
      clientName: 'Mariana',
    }) as Record<string, unknown>;
    expect(input).toMatchObject({ dealId: null, leadRef: 'LEAD-7' });
  });

  it('sin activeVersionId ni versions genera la versión inicial como en Go', () => {
    const input = runPipes(DesignCreatePipes, {
      projectName: 'Cocina',
      clientName: 'Mariana',
    }) as { activeVersionId: string; versions: Array<Record<string, unknown>> };
    expect(input.activeVersionId).toMatch(/^ver_[0-9a-f]{8}_v1$/);
    expect(input.versions).toHaveLength(1);
    expect(input.versions[0]).toMatchObject({
      id: input.activeVersionId,
      versionNumber: 1,
      status: 'draft',
      spaces: [],
      changeLog: 'Creación inicial del proyecto de diseño.',
    });
  });

  it('versions que no es arreglo: issue con el mensaje de Go', async () => {
    const error = await errorOf(() =>
      runPipes(DesignUpdatePipes, {
        projectName: 'Cocina',
        clientName: 'Mariana',
        versions: { no: 'arreglo' },
      }),
    );
    expect(error.details).toEqual([
      { path: 'versions', message: 'versions debe ser un arreglo JSON válido' },
    ]);
  });

  it('query: dealId inválido y search de más de 100 caracteres, en ese orden', async () => {
    const error = await errorOf(() =>
      runPipes([new ZodValidationPipe(ListDesignsQuery)], {
        dealId: 'x',
        search: 'a'.repeat(101),
      }),
    );
    expect(error.details).toEqual([
      { path: 'dealId', message: 'El ID del trato debe ser un UUID válido' },
      {
        path: 'search',
        message: 'La búsqueda no puede superar 100 caracteres',
      },
    ]);
  });
});

describe('designs: CRUD (portado de designs_test.go)', () => {
  it('create: trato de otro tenant -> 404 y no inserta', async () => {
    const { db, query } = fakeDb();
    query.mockResolvedValueOnce(rows([{ exists: false }]));
    const body = runPipes(DesignCreatePipes, {
      leadId: DEAL_ID,
      projectName: 'Cocina Integral',
      clientName: 'Mariana Silva',
    });
    const error = await errorOf(() => build(db).create(auth, body as never));
    expect(error.getStatus()).toBe(404);
    expect(error.message).toBe('El trato asociado no existe');
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('create OK: 201 con id, dealId y activeVersionId', async () => {
    const { db, query } = fakeDb();
    query.mockResolvedValueOnce(rows([{ exists: true }]));
    query.mockResolvedValueOnce(rows([designRow()]));
    const body = runPipes(DesignCreatePipes, {
      id: DESIGN_ID,
      leadId: DEAL_ID,
      projectName: 'Diseño Cocina - Mariana',
      clientName: 'Mariana Silva',
    });
    const out = await build(db).create(auth, body as never);
    expect(out.id).toBe(DESIGN_ID);
    expect(out.dealId).toBe(DEAL_ID);
    expect(out.activeVersionId).not.toBe('');
    const insertParams = query.mock.calls[1][1] as unknown[];
    expect(insertParams[0]).toBe(DESIGN_ID);
    expect(insertParams[1]).toBe(TENANT);
    expect(insertParams[3]).toBeNull(); // project_id
    expect(insertParams[11]).toBe('u1');
  });

  it('create: id duplicado -> 409 CONFLICT', async () => {
    const { db, query } = fakeDb();
    query.mockRejectedValueOnce(
      Object.assign(new Error('dup'), { code: '23505' }),
    );
    const body = runPipes(DesignCreatePipes, {
      id: DESIGN_ID,
      projectName: 'Diseño Cocina',
      clientName: 'Mariana',
    });
    const error = await errorOf(() => build(db).create(auth, body as never));
    expect(error.getStatus()).toBe(409);
    expect(error.code).toBe('CONFLICT');
    expect(error.message).toBe('Ya existe un proyecto de diseño con ese ID');
  });

  it('get: inexistente -> 404', async () => {
    const { db, query } = fakeDb();
    query.mockResolvedValueOnce(rows([]));
    const error = await errorOf(() => build(db).get(auth, DESIGN_ID));
    expect(error.getStatus()).toBe(404);
    expect(error.message).toBe('El proyecto de diseño no existe');
  });

  it('update OK: devuelve el proyecto actualizado (200)', async () => {
    const { db, query } = fakeDb();
    query.mockResolvedValueOnce(rows([{ exists: true }]));
    query.mockResolvedValueOnce(
      rows([designRow({ project_name: 'Cocina v2' })]),
    );
    const body = {
      leadId: DEAL_ID,
      projectName: 'Cocina v2',
      clientName: 'Mariana',
      activeVersionId: 'ver_1',
      versions: [{ id: 'ver_1', versionNumber: 1 }],
    };
    const out = await build(db).update(auth, DESIGN_ID, body as never);
    expect(out.projectName).toBe('Cocina v2');
  });

  it('update inexistente -> 404', async () => {
    const { db, query } = fakeDb();
    query.mockResolvedValueOnce(rows([]));
    const body = {
      projectName: 'Cocina v2',
      clientName: 'Mariana',
    };
    const error = await errorOf(() =>
      build(db).update(auth, DESIGN_ID, body as never),
    );
    expect(error.getStatus()).toBe(404);
  });

  it('delete: 204 cuando borra y 404 cuando no existe', async () => {
    const { db, query } = fakeDb();
    query.mockResolvedValueOnce(rows([], 1));
    await expect(build(db).delete(auth, DESIGN_ID)).resolves.toBeUndefined();
    query.mockResolvedValueOnce(rows([], 0));
    const error = await errorOf(() => build(db).delete(auth, DESIGN_ID));
    expect(error.getStatus()).toBe(404);
  });

  it('list: siempre { data: [] } como array, nunca null', async () => {
    const { db, query } = fakeDb();
    query.mockResolvedValueOnce(rows([]));
    const out = await build(db).list(auth, { dealId: '', search: '' });
    expect(out).toEqual({ data: [] });
  });

  it('get OK: mapea columnas a camelCase y omite dealId si es null', async () => {
    const { db, query } = fakeDb();
    query.mockResolvedValueOnce(
      rows([designRow({ deal_id: null, lead_id: 'LEAD-1' })]),
    );
    const out = await build(db).get(auth, DESIGN_ID);
    expect(out).not.toHaveProperty('dealId');
    expect(out.leadId).toBe('LEAD-1');
    expect(out.createdAt).toBe('2026-12-10T09:22:31.123456Z');
  });
});

describe('designs: fotos (portado de designs_test.go)', () => {
  const multipart = 'multipart/form-data; boundary=xyz';

  it('design inexistente o de otro tenant -> 404', async () => {
    const { db, query } = fakeDb();
    query.mockResolvedValueOnce(rows([{ exists: false }]));
    const error = await errorOf(() =>
      build(db).uploadPhoto(auth, DESIGN_ID, multipart, [
        photoFile('file', JPEG),
      ]),
    );
    expect(error.getStatus()).toBe(404);
    expect(error.message).toBe('El proyecto de diseño no existe');
  });

  it('contenido que no es imagen -> 400 con issue en file', async () => {
    const { db, query } = fakeDb();
    const error = await errorOf(() =>
      build(db).uploadPhoto(auth, DESIGN_ID, multipart, [
        photoFile('file', Buffer.from('<html>not an image</html>')),
      ]),
    );
    expect(error.getStatus()).toBe(400);
    expect(error.details).toEqual([
      { path: 'file', message: 'Formato no válido; permitidos: imágenes, PDF, Excel, Word, video y GLB' },
    ]);
    expect(query).not.toHaveBeenCalled();
  });

  it('JPEG válido -> 201 con url relativa, contentType y fileSize', async () => {
    const { db, query } = fakeDb();
    query.mockResolvedValueOnce(rows([{ exists: true }]));
    query.mockResolvedValueOnce(rows([photoRow]));
    const out = await build(db).uploadPhoto(auth, DESIGN_ID, multipart, [
      photoFile('file', JPEG),
    ]);
    expect(out).toEqual({
      id: PHOTO_ID,
      designId: DESIGN_ID,
      url: `/designs/${DESIGN_ID}/photos/${PHOTO_ID}/file`,
      contentType: 'image/jpeg',
      fileSize: JPEG.length,
      createdAt: '2026-12-10T09:22:31Z',
    });
  });

  it('subida sin multipart, sin campo file, vacía o con otro campo: mensajes de Go', async () => {
    const { db } = fakeDb();
    const controller = build(db);
    const json = await errorOf(() =>
      controller.uploadPhoto(auth, DESIGN_ID, 'application/json', []),
    );
    expect(json.details).toEqual([
      { path: 'file', message: 'Solicitud multipart inválida' },
    ]);

    const missing = await errorOf(() =>
      controller.uploadPhoto(auth, DESIGN_ID, multipart, [
        photoFile('other', JPEG),
      ]),
    );
    expect(missing.details).toEqual([
      { path: 'file', message: 'La imagen es obligatoria' },
    ]);

    const empty = await errorOf(() =>
      controller.uploadPhoto(auth, DESIGN_ID, multipart, [
        photoFile('file', Buffer.alloc(0)),
      ]),
    );
    expect(empty.details).toEqual([
      { path: 'file', message: 'La imagen está vacía' },
    ]);
  });

  it('descarga de foto: 200 con Content-Type, Cache-Control y nosniff', async () => {
    const { db, query } = fakeDb();
    query.mockResolvedValueOnce(
      rows([{ content_type: 'image/jpeg', image_data: JPEG }]),
    );
    const res = { set: vi.fn() } as unknown as Response;
    const file = await build(db).getPhotoFile(auth, DESIGN_ID, PHOTO_ID, res);
    expect(file).toBeInstanceOf(StreamableFile);
    expect(file.getHeaders().type).toBe('image/jpeg');
    expect(res.set).toHaveBeenCalledWith({
      'Content-Type': 'image/jpeg',
      'Content-Length': String(JPEG.length),
      'Cache-Control': 'private, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
    });
  });

  it('descarga de foto inexistente -> 404 "La imagen no existe"', async () => {
    const { db, query } = fakeDb();
    query.mockResolvedValueOnce(rows([]));
    const res = { set: vi.fn() } as unknown as Response;
    const error = await errorOf(() =>
      build(db).getPhotoFile(auth, DESIGN_ID, PHOTO_ID, res),
    );
    expect(error.getStatus()).toBe(404);
    expect(error.message).toBe('La imagen no existe');
  });

  it('borrar foto: 204 si existe y 404 "La imagen no existe" si no', async () => {
    const { db, query } = fakeDb();
    query.mockResolvedValueOnce(rows([], 1));
    await expect(
      build(db).deletePhoto(auth, DESIGN_ID, PHOTO_ID),
    ).resolves.toBeUndefined();
    query.mockResolvedValueOnce(rows([], 0));
    const error = await errorOf(() =>
      build(db).deletePhoto(auth, DESIGN_ID, PHOTO_ID),
    );
    expect(error.getStatus()).toBe(404);
    expect(error.message).toBe('La imagen no existe');
  });
});

describe('designs: sniff de imagen (http.DetectContentType para JPEG, PNG y WebP)', () => {
  it('reconoce JPEG, PNG y WebP por firma y rechaza el resto', () => {
    const png = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0,
    ]);
    const webp = Buffer.concat([
      Buffer.from('RIFF'),
      Buffer.from([0, 0, 0, 0]),
      Buffer.from('WEBPVP8 '),
    ]);
    expect(sniffImageMime(JPEG)).toBe('image/jpeg');
    expect(sniffImageMime(png)).toBe('image/png');
    expect(sniffImageMime(webp)).toBe('image/webp');
    expect(sniffImageMime(Buffer.from('GIF89a....'))).toBe(
      'application/octet-stream',
    );
  });
});

describe('sniffDesignFileMime', () => {
  const zip = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0]);
  const ole = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);

  it('detecta PDF, video y GLB por contenido', () => {
    expect(sniffDesignFileMime(Buffer.from('%PDF-1.7 ....'))).toBe(
      'application/pdf',
    );
    const mp4 = Buffer.concat([Buffer.alloc(4), Buffer.from('ftypisom....')]);
    expect(sniffDesignFileMime(mp4)).toBe('video/mp4');
    const mov = Buffer.concat([Buffer.alloc(4), Buffer.from('ftypqt  ....')]);
    expect(sniffDesignFileMime(mov)).toBe('video/quicktime');
    expect(sniffDesignFileMime(Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0]))).toBe(
      'video/webm',
    );
    expect(sniffDesignFileMime(Buffer.from('glTF....'))).toBe(
      'model/gltf-binary',
    );
  });

  it('distingue Office por extensión y rechaza ZIP/OLE ajenos', () => {
    expect(sniffDesignFileMime(zip, 'Datos.XLSX')).toBe(XLSX_MIME);
    expect(sniffDesignFileMime(zip, 'memo.docx')).toBe(DOCX_MIME);
    expect(sniffDesignFileMime(zip, 'virus.zip')).toBe(
      'application/octet-stream',
    );
    expect(sniffDesignFileMime(ole, 'a.xls')).toBe('application/vnd.ms-excel');
    expect(sniffDesignFileMime(ole, 'a.doc')).toBe('application/msword');
    expect(sniffDesignFileMime(ole, 'a.msi')).toBe('application/octet-stream');
  });
});
