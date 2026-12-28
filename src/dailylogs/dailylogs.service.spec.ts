import { describe, expect, it, vi } from 'vitest';
import type { ApiError } from '../common/http/api-error.js';
import type { DatabaseService } from '../database/database.service.js';
import { DailyLogsRepository } from './dailylogs.repository.js';
import { DailyLogsService } from './dailylogs.service.js';
import {
  MAX_DAILY_LOG_PHOTO_BYTES,
  SaveDailyLogBody,
  sniffImageMime,
  validatePhotoFile,
} from './dailylogs.validation.js';

type Rows = Record<string, unknown>[];

/** DatabaseService falso: `route` decide las filas según el SQL y los parámetros. */
function fakeDb(route: (sql: string, params: unknown[]) => Rows, rowCount = 0) {
  const query = vi.fn(async (sql: string, params?: unknown[]) => ({
    rows: route(sql, params ?? []),
    rowCount,
  }));
  const tx = { query };
  const transaction = vi.fn(async (fn: (t: typeof tx) => Promise<unknown>) =>
    fn(tx),
  );
  return { db: { query, transaction } as unknown as DatabaseService, query };
}

async function captureError(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (err) {
    return err as ApiError;
  }
  throw new Error('expected the promise to reject');
}

const body = (overrides: Record<string, unknown> = {}) =>
  SaveDailyLogBody.parse({ weather: 'sunny', ...overrides });

/** Filas de `project_daily_logs` tal como las devuelve el SELECT/RETURNING. */
const logRow = (overrides: Rows[number] = {}) => ({
  id: 'log-1',
  project_id: 'p1',
  log_date: '2026-12-09',
  weather: 'sunny',
  officials_count: 2,
  helpers_count: 3,
  downtime_hours: 0,
  downtime_reason: '',
  notes: 'Avance de mampostería',
  visible_to_client: true,
  author_name: 'Usuario',
  author_role: 'Obra',
  created_at: '2026-12-09 10:00:00.5+00',
  ...overrides,
});

/** Eco del INSERT/UPDATE: devuelve la fila con los parámetros que recibió la consulta. */
function echoLog(params: unknown[]): Rows {
  return [
    logRow({
      id: 'log-new',
      project_id: params[1],
      log_date: params[2],
      weather: params[3],
      officials_count: params[4],
      helpers_count: params[5],
      downtime_hours: params[6],
      downtime_reason: params[7],
      notes: params[8],
      visible_to_client: params[9],
      author_name: params[10],
      author_role: params[11],
    }),
  ];
}

describe('DailyLogsService (portado de internal/dailylogs/dailylogs_test.go)', () => {
  it('lists logs for existing project', async () => {
    const { db } = fakeDb((sql) => {
      if (sql.includes('SELECT EXISTS (SELECT 1 FROM projects'))
        return [{ exists: true }];
      if (sql.includes('FROM project_daily_logs')) return [logRow()];
      return [];
    });
    const service = new DailyLogsService(new DailyLogsRepository(db));

    const logs = await service.list('t1', 'p1');

    expect(logs).toHaveLength(1);
    expect(logs[0]?.totalWorkers).toBe(5);
    expect(logs[0]?.photos).toEqual([]);
    expect(logs[0]?.createdAt).toBe('2026-12-09T10:00:00.5Z');
  });

  it('returns 404 "Proyecto no encontrado" when the project is missing on list', async () => {
    const { db } = fakeDb(() => [{ exists: false }]);
    const service = new DailyLogsService(new DailyLogsRepository(db));

    const err = await captureError(service.list('t1', 'p1'));

    expect(err.getStatus()).toBe(404);
    expect(err.message).toBe('Proyecto no encontrado');
  });

  it('creates log with defaults applied', async () => {
    const { db, query } = fakeDb((sql, params) => {
      if (sql.includes('SELECT EXISTS (SELECT 1 FROM projects'))
        return [{ exists: true }];
      if (sql.includes('INSERT INTO project_daily_logs'))
        return echoLog(params);
      return [];
    });
    const service = new DailyLogsService(new DailyLogsRepository(db));

    const res = await service.create(
      't1',
      'p1',
      'u1',
      body({
        officialsCount: 2,
        helpersCount: 1,
        downtimeHours: 3,
        notes: '  Jornada normal  ',
      }),
    );

    expect(res.notes).toBe('Jornada normal');
    expect(res.totalWorkers).toBe(3);
    expect(res.downtimeHours).toBe(0);
    expect(res.authorName).toBe('Usuario');
    expect(res.authorRole).toBe('Obra');
    const insert = query.mock.calls.find(([sql]) =>
      sql.includes('INSERT INTO project_daily_logs'),
    );
    expect(insert?.[1]?.[6]).toBe(0);
    expect(insert?.[1]?.[12]).toBe('u1');
  });

  it('rejects empty notes with 400 VALIDATION_ERROR and no details', async () => {
    const { db } = fakeDb((sql) =>
      sql.includes('EXISTS') ? [{ exists: true }] : [],
    );
    const service = new DailyLogsService(new DailyLogsRepository(db));

    const err = await captureError(service.create('t1', 'p1', 'u1', body()));

    expect(err.getStatus()).toBe(400);
    expect(err.code).toBe('VALIDATION_ERROR');
    expect(err.message).toBe('Las notas de la jornada son obligatorias');
    expect(err.details).toBeUndefined();
  });

  it('rejects invalid weather', async () => {
    const { db } = fakeDb((sql) =>
      sql.includes('EXISTS') ? [{ exists: true }] : [],
    );
    const service = new DailyLogsService(new DailyLogsRepository(db));

    const err = await captureError(
      service.create('t1', 'p1', 'u1', body({ weather: 'snowy', notes: 'x' })),
    );

    expect(err.getStatus()).toBe(400);
    expect(err.message).toBe('La condición climática no es válida');
  });

  it('returns 404 when updating a missing log', async () => {
    const { db } = fakeDb(() => []);
    const service = new DailyLogsService(new DailyLogsRepository(db));

    const err = await captureError(
      service.update(
        't1',
        'p1',
        'log-x',
        body({ weather: 'rainy', notes: 'x' }),
      ),
    );

    expect(err.getStatus()).toBe(404);
    expect(err.message).toBe('Entrada de bitácora no encontrada');
  });

  it('deletes existing log', async () => {
    const { db } = fakeDb(() => [], 1);
    const service = new DailyLogsService(new DailyLogsRepository(db));

    await expect(service.delete('t1', 'p1', 'log-1')).resolves.toBeUndefined();
  });

  it('returns 404 when deleting a missing log', async () => {
    const { db } = fakeDb(() => [], 0);
    const service = new DailyLogsService(new DailyLogsRepository(db));

    const err = await captureError(service.delete('t1', 'p1', 'log-x'));

    expect(err.getStatus()).toBe(404);
    expect(err.message).toBe('Entrada de bitácora no encontrada');
  });

  it('uploads photo to existing log with the caption trimmed', async () => {
    // Eco del INSERT de la foto: devuelve id, log_id y caption tal como llegaron como parámetros.
    const { db } = fakeDb((sql, params) => {
      if (sql.includes('SELECT EXISTS (')) return [{ exists: true }];
      return [
        {
          id: 'photo-1',
          log_id: params[2],
          caption: params[3],
          created_at: '2026-12-10 09:22:31.123456+00',
        },
      ];
    });
    const service = new DailyLogsService(new DailyLogsRepository(db));

    const photo = await service.uploadPhoto(
      't1',
      'p1',
      'log-1',
      'image/jpeg',
      '  Fachada  ',
      Buffer.from('bytes'),
    );

    expect(photo.caption).toBe('Fachada');
    expect(photo.logId).toBe('log-1');
    expect(photo.url).toBe(
      '/crm/projects/p1/daily-logs/log-1/photos/photo-1/file',
    );
  });

  it('rejects photo for missing log with 404', async () => {
    const { db } = fakeDb(() => [{ exists: false }]);
    const service = new DailyLogsService(new DailyLogsRepository(db));

    const err = await captureError(
      service.uploadPhoto(
        't1',
        'p1',
        'log-x',
        'image/jpeg',
        '',
        Buffer.from('bytes'),
      ),
    );

    expect(err.getStatus()).toBe(404);
    expect(err.message).toBe('Entrada de bitácora no encontrada');
  });
});

describe('DailyLogsService: orden y reglas de normalización (Go)', () => {
  it('checks the project before validating the body on create', async () => {
    const { db, query } = fakeDb(() => [{ exists: false }]);
    const service = new DailyLogsService(new DailyLogsRepository(db));

    const err = await captureError(service.create('t1', 'p1', 'u1', body()));

    expect(err.getStatus()).toBe(404);
    expect(err.message).toBe('Proyecto no encontrado');
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('validates the body before looking up the log on update', async () => {
    const { db, query } = fakeDb(() => []);
    const service = new DailyLogsService(new DailyLogsRepository(db));

    const err = await captureError(
      service.update('t1', 'p1', 'log-x', body({ notes: '' })),
    );

    expect(err.getStatus()).toBe(400);
    expect(err.message).toBe('Las notas de la jornada son obligatorias');
    expect(query).not.toHaveBeenCalled();
  });

  it('rejects impossible calendar dates', async () => {
    const { db } = fakeDb(() => [{ exists: true }]);
    const service = new DailyLogsService(new DailyLogsRepository(db));

    const err = await captureError(
      service.create(
        't1',
        'p1',
        'u1',
        body({ date: '2026-02-30', notes: 'x' }),
      ),
    );

    expect(err.message).toBe('La fecha de la bitácora no es válida');
  });

  it('keeps downtime only for rainy weather and reports negative counts and hours', async () => {
    const { db, query } = fakeDb((sql, params) => {
      if (sql.includes('INSERT INTO project_daily_logs'))
        return echoLog(params);
      return [{ exists: true }];
    });
    const service = new DailyLogsService(new DailyLogsRepository(db));

    const rainy = await service.create(
      't1',
      'p1',
      'u1',
      body({
        weather: 'rainy',
        downtimeHours: 2.5,
        downtimeReason: ' lluvia ',
        notes: 'x',
      }),
    );
    expect(rainy.downtimeHours).toBe(2.5);
    expect(rainy.downtimeReason).toBe('lluvia');

    const negativeStaff = await captureError(
      service.create(
        't1',
        'p1',
        'u1',
        body({ officialsCount: -1, notes: 'x' }),
      ),
    );
    expect(negativeStaff.message).toBe(
      'El conteo de personal no puede ser negativo',
    );

    const negativeDowntime = await captureError(
      service.create(
        't1',
        'p1',
        'u1',
        body({ weather: 'rainy', downtimeHours: -1, notes: 'x' }),
      ),
    );
    expect(negativeDowntime.message).toBe(
      'Las horas de paro no pueden ser negativas',
    );
    expect(
      query.mock.calls.filter(([sql]) => sql.includes('INSERT')).length,
    ).toBe(1);
  });
});

describe('validación de fotos (handler Go)', () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]);
  const png = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0,
  ]);
  const webp = Buffer.concat([
    Buffer.from('RIFF'),
    Buffer.from([4, 0, 0, 0]),
    Buffer.from('WEBP'),
  ]);

  it('detects JPEG, PNG and WebP by signature', () => {
    expect(sniffImageMime(jpeg)).toBe('image/jpeg');
    expect(sniffImageMime(png)).toBe('image/png');
    expect(sniffImageMime(webp)).toBe('image/webp');
    expect(sniffImageMime(Buffer.from('GIF89a'))).toBeNull();
  });

  it('accepts supported images and reports the Go messages for the rest, in order', () => {
    expect(validatePhotoFile({ buffer: jpeg }).mime).toBe('image/jpeg');

    // El mensaje literal de Go va en el issue (details), con path "file".
    const issueOf = (file: { buffer: Buffer } | undefined) => {
      try {
        validatePhotoFile(file);
      } catch (err) {
        return (err as ApiError).details;
      }
      throw new Error('expected validatePhotoFile to throw');
    };
    expect(issueOf(undefined)).toEqual([
      { path: 'file', message: 'La imagen es obligatoria' },
    ]);
    expect(issueOf({ buffer: Buffer.alloc(0) })).toEqual([
      { path: 'file', message: 'La imagen está vacía' },
    ]);
    expect(
      issueOf({ buffer: Buffer.alloc(MAX_DAILY_LOG_PHOTO_BYTES + 1, 0xff) }),
    ).toEqual([{ path: 'file', message: 'La imagen no puede superar 2 MB' }]);
    expect(issueOf({ buffer: Buffer.from('GIF89a') })).toEqual([
      { path: 'file', message: 'Formato no válido; solo JPEG, PNG o WebP' },
    ]);
  });
});

describe('Entrada generada por un acta de entrega', () => {
  it('no se edita, ni se borra, ni admite fotos (409)', async () => {
    const repo = { isActEntry: vi.fn(async () => true), logExists: vi.fn(async () => true), update: vi.fn(), delete: vi.fn(), createPhoto: vi.fn() };
    const service = new DailyLogsService(repo as never);
    const body = { date: '2026-12-20', weather: 'sunny', officialsCount: 0, helpersCount: 0, downtimeHours: 0, downtimeReason: '', notes: 'x', visibleToClient: true, authorName: '', authorRole: '' };
    const locked = { status: 409, code: 'DAILY_LOG_LOCKED' };
    await expect(service.update('t1', 'p1', 'l1', body)).rejects.toMatchObject(locked);
    await expect(service.delete('t1', 'p1', 'l1')).rejects.toMatchObject(locked);
    await expect(service.uploadPhoto('t1', 'p1', 'l1', 'image/png', '', Buffer.from('x'))).rejects.toMatchObject(locked);
    expect(repo.update).not.toHaveBeenCalled();
    expect(repo.delete).not.toHaveBeenCalled();
    expect(repo.createPhoto).not.toHaveBeenCalled();
  });
});
