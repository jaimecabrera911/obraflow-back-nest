import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../common/http/api-error.js';
import type { DatabaseService } from '../../database/database.service.js';
import { SurveysRepository } from './surveys.repository.js';
import { SurveysService } from './surveys.service.js';

const TENANT = 't1';
const USER = 'u1';
const DEAL_ID = 'f7a8b9c0-1d2e-4f3a-8b4c-5d6e7f8a9b0c';
const PHOTO_ID = '8f1e2d3c-4b5a-6978-9012-abcdef123456';
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);

function setup() {
  const tx = { query: vi.fn() };
  const query = vi.fn();
  const db = {
    query,
    transaction: vi.fn(async (fn: (t: typeof tx) => Promise<unknown>) =>
      fn(tx),
    ),
  };
  const repo = new SurveysRepository(db as unknown as DatabaseService);
  const service = new SurveysService(repo);
  return { service, query, tx };
}

async function errorOf(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (e) {
    return e as ApiError;
  }
  throw new Error('se esperaba un error');
}

describe('SurveysService', () => {
  it('GET sin trato en el tenant responde 404 "El trato no existe"', async () => {
    const { service, query } = setup();
    query.mockResolvedValueOnce({ rows: [{ exists: false }] });

    const error = await errorOf(service.getSurvey(TENANT, DEAL_ID));
    expect(error.getStatus()).toBe(404);
    expect(error.code).toBe('NOT_FOUND');
    expect(error.message).toBe('El trato no existe');
  });

  it('GET de un trato sin levantamiento devuelve valores nulos y photos vacío', async () => {
    const { service, query } = setup();
    query.mockResolvedValueOnce({ rows: [{ exists: true }] });
    query.mockResolvedValueOnce({ rows: [] }); // sin fila de levantamiento
    query.mockResolvedValueOnce({ rows: [] }); // sin fotos

    const survey = await service.getSurvey(TENANT, DEAL_ID);
    expect(survey).toEqual({
      dealId: DEAL_ID,
      visitDate: null,
      notes: null,
      photos: [],
      updatedAt: null,
    });
  });

  it('PUT guarda el levantamiento y, en prospecting con moveToSiteVisit, pasa a site_visit', async () => {
    const { service, query, tx } = setup();
    tx.query.mockResolvedValueOnce({ rows: [{ stage: 'prospecting' }] }); // FOR UPDATE del trato
    tx.query.mockResolvedValueOnce({ rows: [] }); // sin levantamiento previo
    tx.query.mockResolvedValueOnce({ rows: [] }); // INSERT ... ON CONFLICT
    tx.query.mockResolvedValueOnce({ rows: [] }); // UPDATE crm_deals stage
    // Lectura posterior (fuera de la transacción):
    query.mockResolvedValueOnce({ rows: [{ exists: true }] });
    query.mockResolvedValueOnce({
      rows: [
        {
          visit_date: '2026-11-25',
          notes: '<p>Notas</p>',
          updated_at: '2026-12-10 10:00:00.123+00',
        },
      ],
    });
    query.mockResolvedValueOnce({ rows: [] });

    const survey = await service.upsertSurvey(TENANT, USER, DEAL_ID, {
      visitDate: '2026-11-25',
      notes: '<p>Notas</p>',
      moveToSiteVisit: true,
    });

    expect(survey.visitDate).toBe('2026-11-25');
    expect(survey.updatedAt).toBe('2026-12-10T10:00:00.123Z');
    expect(tx.query.mock.calls[2][1]?.[2]).toBe('2026-11-25');
    expect(tx.query.mock.calls[3][0]).toContain("stage = 'site_visit'");
  });

  it('PUT no cambia la etapa si el trato no está en prospecting', async () => {
    const { service, query, tx } = setup();
    tx.query.mockResolvedValueOnce({ rows: [{ stage: 'quoted' }] });
    tx.query.mockResolvedValueOnce({ rows: [] });
    tx.query.mockResolvedValueOnce({ rows: [] });
    query.mockResolvedValueOnce({ rows: [{ exists: true }] });
    query.mockResolvedValueOnce({ rows: [] });
    query.mockResolvedValueOnce({ rows: [] });

    await service.upsertSurvey(TENANT, USER, DEAL_ID, {
      moveToSiteVisit: true,
    });

    expect(tx.query).toHaveBeenCalledTimes(3);
    expect(
      tx.query.mock.calls.some(([sql]) => String(sql).includes('site_visit')),
    ).toBe(false);
  });

  it('PUT sobre un trato de otro tenant responde 404 y no escribe', async () => {
    const { service, tx } = setup();
    tx.query.mockResolvedValueOnce({ rows: [] }); // FOR UPDATE sin filas

    const error = await errorOf(
      service.upsertSurvey(TENANT, USER, DEAL_ID, { moveToSiteVisit: false }),
    );
    expect(error.getStatus()).toBe(404);
    expect(error.message).toBe('El trato no existe');
    expect(tx.query).toHaveBeenCalledTimes(1);
  });

  it('subir foto a un trato inexistente responde 404 antes de insertar', async () => {
    const { service, query } = setup();
    query.mockResolvedValueOnce({ rows: [{ exists: false }] });

    const error = await errorOf(
      service.uploadPhoto(TENANT, USER, DEAL_ID, {
        area: 'Cocina',
        caption: null,
        contentType: 'image/jpeg',
        data: JPEG,
      }),
    );
    expect(error.getStatus()).toBe(404);
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('subir foto válida guarda tipo, tamaño y área', async () => {
    const { service, query } = setup();
    query.mockResolvedValueOnce({ rows: [{ exists: true }] });
    query.mockResolvedValueOnce({
      rows: [
        {
          id: PHOTO_ID,
          deal_id: DEAL_ID,
          area: 'Cocina',
          caption: 'Estado actual - Cocina',
          content_type: 'image/jpeg',
          file_size: JPEG.length,
          created_at: '2026-12-10 10:00:00+00',
        },
      ],
    });

    const photo = await service.uploadPhoto(TENANT, USER, DEAL_ID, {
      area: 'Cocina',
      caption: 'Estado actual - Cocina',
      contentType: 'image/jpeg',
      data: JPEG,
    });

    const insertParams = query.mock.calls[1][1];
    expect(insertParams).toContain('Cocina');
    expect(insertParams).toContain('image/jpeg');
    expect(insertParams).toContain(JPEG.length);
    expect(photo).toEqual({
      id: PHOTO_ID,
      dealId: DEAL_ID,
      area: 'Cocina',
      caption: 'Estado actual - Cocina',
      contentType: 'image/jpeg',
      fileSize: JPEG.length,
      createdAt: '2026-12-10T10:00:00Z',
    });
  });

  it('descarga de foto: devuelve tipo y contenido; inexistente responde 404 "La fotografía no existe"', async () => {
    const { service, query } = setup();
    query.mockResolvedValueOnce({
      rows: [{ content_type: 'image/jpeg', image_data: JPEG }],
    });

    const file = await service.getPhotoFile(TENANT, DEAL_ID, PHOTO_ID);
    expect(file).toEqual({ contentType: 'image/jpeg', data: JPEG });

    query.mockResolvedValueOnce({ rows: [] });
    const error = await errorOf(
      service.getPhotoFile(TENANT, DEAL_ID, PHOTO_ID),
    );
    expect(error.getStatus()).toBe(404);
    expect(error.message).toBe('La fotografía no existe');
  });

  it('borrar foto: sin filas afectadas responde 404; con filas no devuelve nada', async () => {
    const { service, query } = setup();
    query.mockResolvedValueOnce({ rowCount: 1, rows: [] });
    await expect(
      service.deletePhoto(TENANT, DEAL_ID, PHOTO_ID),
    ).resolves.toBeUndefined();

    query.mockResolvedValueOnce({ rowCount: 0, rows: [] });
    const error = await errorOf(service.deletePhoto(TENANT, DEAL_ID, PHOTO_ID));
    expect(error.getStatus()).toBe(404);
    expect(error.message).toBe('La fotografía no existe');
  });
});
