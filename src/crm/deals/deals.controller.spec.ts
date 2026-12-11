import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import {
  beforeAll,
  afterAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { ApiErrorFilter } from '../../common/http/api-error.filter.js';
import { ErrorReporter } from '../../logging/error-reporter.js';
import { SECURITY_REQUIREMENT_KEY } from '../../security/decorators.js';
import { DealsController } from './deals.controller.js';
import { DEAL_MESSAGES } from './deals.schemas.js';
import { DealsService } from './deals.service.js';

const TENANT = 'aaaaaaaa-0000-4000-8000-000000000001';
const BRANCH = 'bbbbbbbb-0000-4000-8000-00000000000a';
const CLIENT = 'cccccccc-0000-4000-8000-000000000001';
const DEAL = 'dddddddd-0000-4000-8000-000000000001';

describe('DealsController (HTTP)', () => {
  const service = {
    listDeals: vi.fn(),
    kanban: vi.fn(),
    createDeal: vi.fn(),
    getDealById: vi.fn(),
    updateDeal: vi.fn(),
    moveStage: vi.fn(),
  };
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [DealsController],
      providers: [{ provide: DealsService, useValue: service }],
    }).compile();
    app = moduleRef.createNestApplication();
    // Sustituye al SecurityGuard: el tenant llega en la petición como en producción.
    app.use((req: { auth?: unknown }, _res: unknown, next: () => void) => {
      req.auth = { tenantId: TENANT };
      next();
    });
    app.useGlobalFilters(new ApiErrorFilter({} as ErrorReporter));
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    service.kanban.mockResolvedValue({ stages: [] });
    service.createDeal.mockResolvedValue({ id: DEAL });
    service.getDealById.mockResolvedValue({ id: DEAL });
    service.updateDeal.mockResolvedValue({ id: DEAL });
    service.moveStage.mockResolvedValue({ id: DEAL, stage: 'lost' });
    service.listDeals.mockResolvedValue({
      data: [],
      meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
    });
  });

  it('POST /crm/deals -> 201 y el servicio recibe el tenant y el cuerpo validado', async () => {
    const res = await request(app.getHttpServer())
      .post('/crm/deals')
      .send({ clientId: CLIENT, title: '  Edificio Mirador ' });

    expect(res.status).toBe(201);
    expect(service.createDeal).toHaveBeenCalledWith(TENANT, {
      clientId: CLIENT,
      title: 'Edificio Mirador',
    });
  });

  it('POST /crm/deals sin título -> 400 VALIDATION_ERROR con el mensaje de Go', async () => {
    const res = await request(app.getHttpServer())
      .post('/crm/deals')
      .send({ clientId: CLIENT });

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({
      statusCode: 400,
      error: 'VALIDATION_ERROR',
      message: 'Datos inválidos',
      details: [{ path: 'title', message: DEAL_MESSAGES.title }],
    });
    expect(service.createDeal).not.toHaveBeenCalled();
  });

  it('POST /crm/deals con tipo JSON incorrecto -> 400 "JSON inválido" en path vacío', async () => {
    const res = await request(app.getHttpServer())
      .post('/crm/deals')
      .send({ clientId: CLIENT, title: 'Obra', estimatedValue: '100' });

    expect(res.status).toBe(400);
    expect(res.body.details).toEqual([
      { path: '', message: DEAL_MESSAGES.json },
    ]);
  });

  it('GET /crm/deals/kanban (estática) no cae en GET /crm/deals/:id', async () => {
    const res = await request(app.getHttpServer()).get('/crm/deals/kanban');
    expect(res.status).toBe(200);
    expect(service.kanban).toHaveBeenCalledWith(TENANT, undefined);
    expect(service.getDealById).not.toHaveBeenCalled();
  });

  it('GET /crm/deals/kanban?branchId=x -> 400 en branchId sin llegar al servicio', async () => {
    const res = await request(app.getHttpServer()).get(
      '/crm/deals/kanban?branchId=x',
    );
    expect(res.status).toBe(400);
    expect(res.body.details).toEqual([
      { path: 'branchId', message: DEAL_MESSAGES.branchId },
    ]);
    expect(service.kanban).not.toHaveBeenCalled();
  });

  it('GET /crm/deals/:id con id no UUID -> 400 path "id"', async () => {
    const res = await request(app.getHttpServer()).get('/crm/deals/no-es-uuid');
    expect(res.status).toBe(400);
    expect(res.body.details).toEqual([
      { path: 'id', message: DEAL_MESSAGES.dealId },
    ]);
    expect(service.getDealById).not.toHaveBeenCalled();
  });

  it('GET /crm/deals?page=0 -> 400; ?branchId=BRANCH -> filtro pasado al servicio', async () => {
    const bad = await request(app.getHttpServer()).get('/crm/deals?page=0');
    expect(bad.status).toBe(400);
    expect(service.listDeals).not.toHaveBeenCalled();

    const ok = await request(app.getHttpServer()).get(
      `/crm/deals?branchId=${BRANCH}&limit=5`,
    );
    expect(ok.status).toBe(200);
    expect(service.listDeals).toHaveBeenCalledWith(
      TENANT,
      expect.objectContaining({
        branchId: BRANCH,
        limit: 5,
        page: 1,
        sort: 'createdAt',
        order: 'desc',
      }),
    );
  });

  it('PATCH /crm/deals/:id sin campos -> 400 "Debe enviar al menos un campo para actualizar"', async () => {
    const res = await request(app.getHttpServer())
      .patch(`/crm/deals/${DEAL}`)
      .send({});
    expect(res.status).toBe(400);
    expect(res.body.details).toEqual([
      { path: '', message: DEAL_MESSAGES.emptyUpdate },
    ]);
    expect(service.updateDeal).not.toHaveBeenCalled();
  });

  it('POST /crm/deals/:id/stage -> 200 (no 201) y pasa motivo al servicio', async () => {
    const res = await request(app.getHttpServer())
      .post(`/crm/deals/${DEAL}/stage`)
      .send({ stage: 'lost', lostReason: 'Presupuesto fuera de alcance' });

    expect(res.status).toBe(200);
    expect(service.moveStage).toHaveBeenCalledWith(
      TENANT,
      DEAL,
      'lost',
      'Presupuesto fuera de alcance',
    );
  });

  it('POST /crm/deals/:id/stage con stage inválida -> 400 sin llegar al servicio', async () => {
    const res = await request(app.getHttpServer())
      .post(`/crm/deals/${DEAL}/stage`)
      .send({ stage: 'foo' });
    expect(res.status).toBe(400);
    expect(res.body.details).toEqual([
      { path: 'stage', message: DEAL_MESSAGES.stage },
    ]);
    expect(service.moveStage).not.toHaveBeenCalled();
  });

  it('cada ruta declara su permiso: view en GET, manage en POST/PATCH', () => {
    const requirementOf = (method: keyof typeof DealsController.prototype) =>
      Reflect.getMetadata(
        SECURITY_REQUIREMENT_KEY,
        DealsController.prototype[method] as object,
      );

    expect(requirementOf('list')).toEqual({
      mode: 'all',
      permissions: ['crm.deals.view'],
    });
    expect(requirementOf('kanban')).toEqual({
      mode: 'all',
      permissions: ['crm.deals.view'],
    });
    expect(requirementOf('getById')).toEqual({
      mode: 'all',
      permissions: ['crm.deals.view'],
    });
    expect(requirementOf('create')).toEqual({
      mode: 'all',
      permissions: ['crm.deals.manage'],
    });
    expect(requirementOf('update')).toEqual({
      mode: 'all',
      permissions: ['crm.deals.manage'],
    });
    expect(requirementOf('moveStage')).toEqual({
      mode: 'all',
      permissions: ['crm.deals.manage'],
    });
  });
});
