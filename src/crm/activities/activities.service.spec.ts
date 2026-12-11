import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../common/http/api-error.js';
import type { DatabaseService } from '../../database/database.service.js';
import { ActivitiesRepository } from './activities.repository.js';
import { ActivitiesService } from './activities.service.js';

const TENANT = '11111111-1111-4111-8111-111111111111';
const USER = '55555555-5555-4555-8555-555555555555';
const CLIENT = 'a1d2c3b4-5e6f-4a7b-8c9d-0e1f2a3b4c5d';
const DEAL = '22222222-2222-4222-8222-222222222222';
const ACTIVITY = '66666666-6666-4666-8666-666666666666';

const activityRow = (over: Record<string, unknown> = {}) => ({
  id: ACTIVITY,
  client_id: CLIENT,
  deal_id: DEAL,
  user_id: USER,
  type: 'note',
  title: 'Nota',
  description: null,
  scheduled_at: null,
  completed_at: null,
  result_notes: null,
  created_at: '2026-12-10 09:22:31+00',
  updated_at: '2026-12-10 09:22:31+00',
  ...over,
});

function makeService() {
  const db = { query: vi.fn(), transaction: vi.fn() };
  const service = new ActivitiesService(
    new ActivitiesRepository(db as unknown as DatabaseService),
  );
  return { service, db };
}

async function rejectionOf(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (e) {
    return e as ApiError;
  }
  throw new Error('se esperaba un error');
}

describe('ActivitiesService.createActivity', () => {
  it('sin clientId usa el cliente del trato', async () => {
    const { service, db } = makeService();
    db.query
      .mockResolvedValueOnce({ rows: [{ id: DEAL, client_id: CLIENT }] }) // deal
      .mockResolvedValueOnce({ rows: [{ exists: true }] }) // client
      .mockResolvedValueOnce({ rows: [activityRow()] }); // insert

    const activity = await service.createActivity(TENANT, USER, {
      dealId: DEAL,
      clientId: null,
      type: 'note',
      title: 'Nota',
      description: null,
      scheduledAt: null,
    });

    const insertParams = db.query.mock.calls[2][1];
    expect(insertParams[2]).toBe(CLIENT); // client_id
    expect(insertParams[3]).toBe(DEAL); // deal_id
    expect(insertParams[1]).toBe(USER); // user_id
    expect(activity.createdAt).toBe('2026-12-10T09:22:31Z');
  });

  it('trato de otro tenant -> 404 "El trato no existe"', async () => {
    const { service, db } = makeService();
    db.query.mockResolvedValueOnce({ rows: [] });
    const error = await rejectionOf(
      service.createActivity(TENANT, USER, {
        dealId: DEAL,
        clientId: null,
        type: 'note',
        title: 'Nota',
        description: null,
        scheduledAt: null,
      }),
    );
    expect(error.getStatus()).toBe(404);
    expect(error.message).toBe('El trato no existe');
  });

  it('cliente de otro tenant -> 404 "El cliente no existe"', async () => {
    const { service, db } = makeService();
    db.query.mockResolvedValueOnce({ rows: [{ exists: false }] });
    const error = await rejectionOf(
      service.createActivity(TENANT, USER, {
        dealId: null,
        clientId: CLIENT,
        type: 'note',
        title: 'Nota',
        description: null,
        scheduledAt: null,
      }),
    );
    expect(error.getStatus()).toBe(404);
    expect(error.message).toBe('El cliente no existe');
  });
});

describe('ActivitiesService.completeActivity', () => {
  it('completa una actividad pendiente con notas de resultado', async () => {
    const { service, db } = makeService();
    db.query
      .mockResolvedValueOnce({ rows: [activityRow()] })
      .mockResolvedValueOnce({
        rows: [
          activityRow({
            completed_at: '2026-12-10 10:00:00+00',
            result_notes: 'Terreno verificado',
          }),
        ],
      });

    const activity = await service.completeActivity(
      TENANT,
      ACTIVITY,
      'Terreno verificado',
    );

    expect(activity.completedAt).toBe('2026-12-10T10:00:00Z');
    expect(activity.resultNotes).toBe('Terreno verificado');
    const completeParams = db.query.mock.calls[1][1];
    expect(completeParams[1]).toBe('Terreno verificado');
  });

  it('ya completada -> 409 ACTIVITY_ALREADY_COMPLETED', async () => {
    const { service, db } = makeService();
    db.query.mockResolvedValueOnce({
      rows: [activityRow({ completed_at: '2026-12-10 10:00:00+00' })],
    });
    const error = await rejectionOf(
      service.completeActivity(TENANT, ACTIVITY, null),
    );
    expect(error.getStatus()).toBe(409);
    expect(error.code).toBe('ACTIVITY_ALREADY_COMPLETED');
    expect(error.message).toBe('La actividad ya está completada');
  });

  it('no existe en el tenant -> 404 "La actividad no existe"', async () => {
    const { service, db } = makeService();
    db.query.mockResolvedValueOnce({ rows: [] });
    const error = await rejectionOf(
      service.completeActivity(TENANT, ACTIVITY, null),
    );
    expect(error.getStatus()).toBe(404);
    expect(error.message).toBe('La actividad no existe');
  });
});

describe('ActivitiesService.deleteActivity', () => {
  it('borra y resuelve sin valor', async () => {
    const { service, db } = makeService();
    db.query.mockResolvedValueOnce({ rowCount: 1, rows: [] });
    await expect(
      service.deleteActivity(TENANT, ACTIVITY),
    ).resolves.toBeUndefined();
  });

  it('no existe en el tenant -> 404 "La actividad no existe"', async () => {
    const { service, db } = makeService();
    db.query.mockResolvedValueOnce({ rowCount: 0, rows: [] });
    const error = await rejectionOf(service.deleteActivity(TENANT, ACTIVITY));
    expect(error.getStatus()).toBe(404);
    expect(error.message).toBe('La actividad no existe');
  });
});

describe('ActivitiesService.listActivities', () => {
  it('filtra por estado pendiente, pagina y calcula totalPages', async () => {
    const { service, db } = makeService();
    db.query
      .mockResolvedValueOnce({ rows: [{ total: 45 }] })
      .mockResolvedValueOnce({ rows: [activityRow()] });

    const res = await service.listActivities(TENANT, {
      status: 'pending',
      dealId: DEAL,
      page: 3,
      limit: 20,
    });

    const countSql = db.query.mock.calls[0][0] as string;
    expect(countSql).toContain('completed_at IS NULL');
    expect(db.query.mock.calls[0][1]).toEqual([TENANT, DEAL]);

    const listSql = db.query.mock.calls[1][0] as string;
    expect(listSql).toContain('LIMIT $3 OFFSET $4');
    expect(db.query.mock.calls[1][1]).toEqual([TENANT, DEAL, 20, 40]);

    expect(res.meta).toEqual({ page: 3, limit: 20, total: 45, totalPages: 3 });
    expect(res.data).toHaveLength(1);
  });

  it('sin resultados devuelve data [] y totalPages 0', async () => {
    const { service, db } = makeService();
    db.query
      .mockResolvedValueOnce({ rows: [{ total: 0 }] })
      .mockResolvedValueOnce({ rows: [] });
    const res = await service.listActivities(TENANT, { page: 1, limit: 20 });
    expect(res).toEqual({
      data: [],
      meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
    });
  });
});
