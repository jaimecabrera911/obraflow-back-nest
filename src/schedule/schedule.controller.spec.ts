import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { ApiErrorFilter } from '../common/http/api-error.filter.js';
import { DatabaseService } from '../database/database.service.js';
import { AuthContext } from '../security/auth-context.js';
import { ScheduleController } from './schedule.controller.js';
import { ScheduleService } from './schedule.service.js';

const PROJECT = '11111111-1111-4111-8111-111111111111';
const TASK = '22222222-2222-4222-8222-222222222222';
const BEFORE = '33333333-3333-4333-8333-333333333333';
const USER = '44444444-4444-4444-8444-444444444444';

/**
 * Prueba HTTP de las rutas del cronograma con el servicio simulado. Los guards globales
 * (SecurityGuard) viven en AppModule; aquí se inyecta el AuthContext directamente.
 */
describe('ScheduleController (HTTP)', () => {
  let app: INestApplication;
  const service = {
    list: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    move: vi.fn(),
    delete: vi.fn(),
    addComment: vi.fn(),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [ScheduleController],
      providers: [
        { provide: ScheduleService, useValue: service },
        // El ProjectScopeGuard consulta la asignación: aquí el usuario está asignado.
        { provide: DatabaseService, useValue: { query: async () => ({ rowCount: 1, rows: [{ status: 'active' }] }) } },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    // Mismo envelope de error que el resto de la API (statusCode, error, message, details).
    app.useGlobalFilters(new ApiErrorFilter());
    app.use((req: unknown, _res: unknown, next: () => void) => {
      Object.assign(req as object, {
        auth: new AuthContext(
          USER,
          'tenant',
          'session',
          'role',
          new Set(['schedule.view', 'schedule.manage']),
        ),
      });
      next();
    });
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  const base = `/crm/projects/${PROJECT}/schedule`;

  it('GET devuelve { projectId, items } con 200', async () => {
    service.list.mockResolvedValue([]);
    const res = await request(app.getHttpServer()).get(base);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ projectId: PROJECT, items: [] });
  });

  it('GET con projectId inválido responde 400', async () => {
    const res = await request(app.getHttpServer()).get(
      '/crm/projects/no-uuid/schedule',
    );
    expect(res.status).toBe(400);
    expect(res.body.details).toEqual([
      { path: 'id', message: 'El ID del proyecto debe ser un UUID válido' },
    ]);
    expect(service.list).not.toHaveBeenCalled();
  });

  it.each([
    [
      'raíz con capítulo',
      {
        title: 'Cimentación',
        chapterName: 'Estructura',
        startDate: '2026-01-01',
        endDate: '2026-01-10',
        progressPct: 0,
        status: 'pending',
      },
    ],
    [
      'raíz sin capítulo',
      {
        title: 'Cimentación',
        startDate: '2026-01-01',
        endDate: '2026-01-10',
        progressPct: 0,
        status: 'pending',
      },
    ],
    [
      'hijo con capítulo',
      {
        parentId: TASK,
        title: 'Encofrado',
        chapterName: 'Inventado',
        startDate: '2026-01-01',
        endDate: '2026-01-10',
        progressPct: 0,
        status: 'pending',
      },
    ],
    [
      'hijo sin capítulo',
      {
        parentId: TASK,
        title: 'Encofrado',
        startDate: '2026-01-01',
        endDate: '2026-01-10',
        progressPct: 0,
        status: 'pending',
      },
    ],
    [
      'hijo con capítulo null',
      {
        parentId: TASK,
        title: 'Encofrado',
        chapterName: null,
        startDate: '2026-01-01',
        endDate: '2026-01-10',
        progressPct: 0,
        status: 'pending',
      },
    ],
  ])('POST crea (%s) con 201', async (_name, body) => {
    service.create.mockResolvedValue({ id: 'task' });
    const res = await request(app.getHttpServer()).post(base).send(body);
    expect(res.status).toBe(201);
    expect(service.create).toHaveBeenCalledWith(
      'tenant',
      PROJECT,
      expect.objectContaining({ title: body.title }),
    );
  });

  it('POST con campo desconocido responde 400', async () => {
    const res = await request(app.getHttpServer())
      .post(base)
      .send({ title: 'x', unknownField: 1 });
    expect(res.status).toBe(400);
    expect(res.body.details).toEqual([{ path: '', message: 'JSON inválido' }]);
    expect(service.create).not.toHaveBeenCalled();
  });

  it('PATCH con chapterName legado responde 200', async () => {
    service.update.mockResolvedValue({ id: 'task' });
    const res = await request(app.getHttpServer())
      .patch(`${base}/${TASK}`)
      .send({ chapterName: 'Estructura' });
    expect(res.status).toBe(200);
    expect(service.update).toHaveBeenCalledWith(
      'tenant',
      PROJECT,
      TASK,
      expect.objectContaining({ chapterName: 'Estructura' }),
    );
  });

  it('PATCH con taskId inválido responde 400 antes de leer el cuerpo', async () => {
    const res = await request(app.getHttpServer())
      .patch(`${base}/no-uuid`)
      .send({ status: 'completed' });
    expect(res.status).toBe(400);
    expect(res.body.details).toEqual([
      { path: 'id', message: 'El ID de la tarea debe ser un UUID válido' },
    ]);
    expect(service.update).not.toHaveBeenCalled();
  });

  it('PATCH /move responde 200 con { projectId, items } y reenvía status y beforeId', async () => {
    service.move.mockResolvedValue([]);
    const res = await request(app.getHttpServer())
      .patch(`${base}/${TASK}/move`)
      .send({ status: 'completed', beforeId: BEFORE });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ projectId: PROJECT, items: [] });
    expect(service.move).toHaveBeenCalledWith('tenant', PROJECT, TASK, {
      status: 'completed',
      beforeId: BEFORE,
    });
  });

  it('PATCH /move con beforeId null reenvía null', async () => {
    service.move.mockResolvedValue([]);
    const res = await request(app.getHttpServer())
      .patch(`${base}/${TASK}/move`)
      .send({ status: 'pending', beforeId: null });
    expect(res.status).toBe(200);
    expect(service.move.mock.calls[0][3].beforeId).toBeNull();
  });

  it('DELETE responde 204 sin cuerpo', async () => {
    service.delete.mockResolvedValue(undefined);
    const res = await request(app.getHttpServer()).delete(`${base}/${TASK}`);
    expect(res.status).toBe(204);
    expect(res.text).toBe('');
  });

  it('POST comentario responde 201 y el autor sale del token', async () => {
    service.addComment.mockResolvedValue({ id: TASK, comments: [] });
    const res = await request(app.getHttpServer())
      .post(`${base}/${TASK}/comments`)
      .send({ body: 'Listo', authorId: BEFORE });
    expect(res.status).toBe(400); // authorId no es un campo permitido
    const ok = await request(app.getHttpServer())
      .post(`${base}/${TASK}/comments`)
      .send({ body: 'Listo' });
    expect(ok.status).toBe(201);
    expect(service.addComment).toHaveBeenCalledWith(
      'tenant',
      PROJECT,
      TASK,
      USER,
      { body: 'Listo' },
    );
  });
});
