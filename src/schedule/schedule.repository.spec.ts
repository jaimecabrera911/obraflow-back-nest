import { describe, expect, it, vi } from 'vitest';
import type { DatabaseService } from '../database/database.service.js';
import type { DbTx } from '../database/transaction.js';
import {
  ScheduleRepository,
  lockProject,
  toTask,
} from './schedule.repository.js';
import type { TaskRow } from './schedule.repository.js';

/** DbTx simulado: cada consulta devuelve las filas indicadas. */
function fakeTx(
  ...results: Array<{ rows: unknown[]; rowCount?: number } | Error>
): DbTx & { query: ReturnType<typeof vi.fn> } {
  const query = vi.fn();
  for (const r of results) {
    if (r instanceof Error) query.mockRejectedValueOnce(r);
    else
      query.mockResolvedValueOnce({
        rows: r.rows,
        rowCount: r.rowCount ?? r.rows.length,
      });
  }
  return { query } as unknown as DbTx & { query: ReturnType<typeof vi.fn> };
}

function row(over: Partial<TaskRow> = {}): TaskRow {
  return {
    id: 'task',
    project_id: 'project',
    parent_id: null,
    title: 'Cimentación',
    start_date: '2026-01-01',
    end_date: '2026-01-10',
    progress_pct: 40,
    status: 'pending',
    position: 3,
    assignee_id: null,
    assignee_name: null,
    description: null,
    comments: [],
    ...over,
  };
}

describe('lockProject', () => {
  it('proyecto existente: true', async () => {
    const tx = fakeTx({ rows: [{ '?column?': 1 }] });
    await expect(lockProject(tx, 'tenant', 'project')).resolves.toBe(true);
  });

  it('proyecto inexistente o de otro tenant: false', async () => {
    const tx = fakeTx({ rows: [] });
    await expect(lockProject(tx, 'tenant', 'project')).resolves.toBe(false);
  });

  it('fallo de la base de datos: se propaga', async () => {
    const failure = new Error('falló consulta');
    const tx = fakeTx(failure);
    await expect(lockProject(tx, 'tenant', 'project')).rejects.toBe(failure);
  });

  it('bloquea con FOR UPDATE filtrando por proyecto y tenant', async () => {
    const tx = fakeTx({ rows: [] });
    await lockProject(tx, 'tenant', 'project');
    const [sql, params] = tx.query.mock.calls[0];
    expect(sql).toContain('FOR UPDATE');
    expect(params).toEqual(['project', 'tenant']);
  });
});

describe('toTask (forma JSON de la tarea)', () => {
  it('expone position, assignee, description y comments', () => {
    const task = toTask(row());
    expect(task).toMatchObject({
      position: 3,
      progressPct: 40,
      assignee: null,
      description: null,
      comments: [],
    });
    expect(JSON.parse(JSON.stringify(task))).toHaveProperty('position', 3);
    for (const key of ['assignee', 'description', 'comments']) {
      expect(JSON.parse(JSON.stringify(task))).toHaveProperty(key);
    }
  });

  it('comments nunca es null: sin arreglo, []', () => {
    expect(toTask(row({ comments: null })).comments).toEqual([]);
  });

  it('asignado solo si llegan id y nombre', () => {
    expect(
      toTask(row({ assignee_id: 'u1', assignee_name: null })).assignee,
    ).toBeNull();
    expect(
      toTask(row({ assignee_id: 'u1', assignee_name: 'Ana' })).assignee,
    ).toEqual({ id: 'u1', name: 'Ana' });
  });

  it('mapea los comentarios con las claves de Go', () => {
    const task = toTask(
      row({
        comments: [
          {
            id: 'c1',
            authorId: 'u1',
            authorName: 'Ana',
            body: 'Listo',
            createdAt: '2026-01-01T00:00:00.000Z',
          },
        ],
      }),
    );
    expect(task.comments).toEqual([
      {
        id: 'c1',
        authorId: 'u1',
        authorName: 'Ana',
        body: 'Listo',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ]);
  });
});

describe('ScheduleRepository (transacciones con DatabaseService simulado)', () => {
  function makeDb(tx: DbTx) {
    return {
      query: vi.fn(),
      transaction: vi.fn(async (fn: (t: DbTx) => Promise<unknown>) => fn(tx)),
    };
  }

  it('update devuelve null si el proyecto no existe, sin tocar la tarea', async () => {
    const tx = fakeTx({ rows: [] });
    const db = makeDb(tx);
    const repo = new ScheduleRepository(db as unknown as DatabaseService);
    await expect(
      repo.update('tenant', 'project', 'task', { status: 'completed' }),
    ).resolves.toBeNull();
    expect(tx.query).toHaveBeenCalledTimes(1);
  });

  it('delete devuelve false si la tarea no existe', async () => {
    const tx = fakeTx({ rows: [{ '?column?': 1 }] }, { rows: [] });
    const repo = new ScheduleRepository(
      makeDb(tx) as unknown as DatabaseService,
    );
    await expect(repo.delete('tenant', 'project', 'task')).resolves.toBe(false);
  });

  it('delete traduce la violación de FK (23503) a 409 TASK_HAS_CHILDREN', async () => {
    const fkError = Object.assign(new Error('fk'), { code: '23503' });
    const tx = fakeTx(
      { rows: [{ '?column?': 1 }] },
      { rows: [{ parent_id: null, status: 'pending' }] },
      { rows: [{ found: false }] },
      fkError,
    );
    const repo = new ScheduleRepository(
      makeDb(tx) as unknown as DatabaseService,
    );
    await expect(
      repo.delete('tenant', 'project', 'task'),
    ).rejects.toMatchObject({
      code: 'TASK_HAS_CHILDREN',
      message: 'La tarea tiene hijos y no se puede eliminar',
    });
  });

  it('delete no traduce otros errores de la base de datos', async () => {
    const other = Object.assign(new Error('boom'), { code: '40001' });
    const tx = fakeTx(
      { rows: [{ '?column?': 1 }] },
      { rows: [{ parent_id: null, status: 'pending' }] },
      { rows: [{ found: false }] },
      other,
    );
    const repo = new ScheduleRepository(
      makeDb(tx) as unknown as DatabaseService,
    );
    await expect(repo.delete('tenant', 'project', 'task')).rejects.toBe(other);
  });
});
