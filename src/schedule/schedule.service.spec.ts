import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../common/http/api-error.js';
import type { ScheduleRepository } from './schedule.repository.js';
import { ScheduleService } from './schedule.service.js';
import type { PatchInput, SaveInput } from './schedule.schemas.js';
import type { Task } from './schedule.types.js';

const TENANT = 'tenant';
const PROJECT = 'project';
const TASK = 'task';
const SAMPLE_USER_ID = '33333333-3333-4333-8333-333333333333';
const PARENT_ID = '11111111-1111-4111-8111-111111111111';

/** Repositorio simulado (equivalente al fakeRepo de Go). Sustituye a ScheduleRepository, que usa DatabaseService. */
function makeRepo() {
  return {
    list: vi.fn<ScheduleRepository['list']>(),
    create: vi.fn<ScheduleRepository['create']>(),
    update: vi.fn<ScheduleRepository['update']>(),
    delete: vi.fn<ScheduleRepository['delete']>(),
    move: vi.fn<ScheduleRepository['move']>(),
    addComment: vi.fn<ScheduleRepository['addComment']>(),
  };
}

type RepoMock = ReturnType<typeof makeRepo>;

function task(over: Partial<Task> = {}): Task {
  return {
    id: TASK,
    projectId: PROJECT,
    parentId: null,
    title: 'Cimentación',
    startDate: '2026-01-01',
    endDate: '2026-01-10',
    progressPct: 0,
    status: 'pending',
    position: 0,
    assignee: null,
    description: null,
    comments: [],
    ...over,
  };
}

function saveInput(over: Partial<SaveInput> = {}): SaveInput {
  return {
    title: 'Cimentación',
    startDate: '2026-01-01',
    endDate: '2026-01-10',
    progressPct: 25,
    status: 'in_progress',
    ...over,
  };
}

function childInput(over: Partial<SaveInput> = {}): SaveInput {
  return saveInput({
    parentId: PARENT_ID,
    title: 'Encofrado',
    startDate: '2026-01-01',
    endDate: '2026-01-05',
    progressPct: 0,
    status: 'pending',
    ...over,
  });
}

/** Ejecuta la promesa y devuelve el ApiError que rechaza (falla si resuelve o no es ApiError). */
async function rejectionOf(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (err) {
    if (err instanceof ApiError) return err;
    throw err;
  }
  throw new Error('se esperaba un rechazo');
}

describe('ScheduleService', () => {
  let repo: RepoMock;
  let service: ScheduleService;

  beforeEach(() => {
    repo = makeRepo();
    service = new ScheduleService(repo as unknown as ScheduleRepository);
  });

  describe('create', () => {
    it.each([
      ['título vacío', { title: '' }, 'title', 'El título es obligatorio'],
      [
        'fechas con formato incorrecto',
        { startDate: '01/01/2026' },
        'startDate',
        'Debe usar el formato YYYY-MM-DD',
      ],
      [
        'fechas invertidas',
        { startDate: '2026-01-03', endDate: '2026-01-02' },
        'endDate',
        'La fecha final debe ser mayor o igual a la inicial',
      ],
      [
        'progreso fuera de rango',
        { progressPct: 101 },
        'progressPct',
        'Debe estar entre 0 y 100',
      ],
      ['estado no válido', { status: 'done' }, 'status', 'Estado no válido'],
    ])('rechaza %s con 400', async (_name, override, path, message) => {
      const err = await rejectionOf(
        service.create(TENANT, PROJECT, saveInput(override)),
      );
      expect(err.getStatus()).toBe(400);
      expect(err.details).toEqual([{ path, message }]);
      expect(repo.create).not.toHaveBeenCalled();
    });

    it('ignora el capítulo que envía el cliente', async () => {
      const want = task({
        id: 'task',
        parentId: PARENT_ID,
        title: 'Encofrado',
      });
      repo.create.mockResolvedValue(want);
      const got = await service.create(
        TENANT,
        PROJECT,
        childInput({ chapterName: 'Capítulo inventado por el cliente' }),
      );
      expect(got).toBe(want);
      expect(repo.create.mock.calls[0][2]).toMatchObject({
        title: 'Encofrado',
        parentId: PARENT_ID,
      });
    });

    it('acepta una tarea raíz sin capítulo', async () => {
      const want = task();
      repo.create.mockResolvedValue(want);
      await expect(service.create(TENANT, PROJECT, saveInput())).resolves.toBe(
        want,
      );
    });

    it('acepta una subtarea sin capítulo', async () => {
      const want = task({ parentId: PARENT_ID, title: 'Encofrado' });
      repo.create.mockResolvedValue(want);
      await expect(service.create(TENANT, PROJECT, childInput())).resolves.toBe(
        want,
      );
    });

    it('recorta título, fechas y estado antes de guardar', async () => {
      repo.create.mockResolvedValue(task());
      await service.create(
        TENANT,
        PROJECT,
        saveInput({
          title: '  Cimentación ',
          startDate: ' 2026-01-01',
          endDate: '2026-01-10 ',
          status: ' in_progress ',
        }),
      );
      expect(repo.create.mock.calls[0][2]).toMatchObject({
        title: 'Cimentación',
        startDate: '2026-01-01',
        endDate: '2026-01-10',
        status: 'in_progress',
      });
    });

    it('valida el UUID del padre con path id', async () => {
      const err = await rejectionOf(
        service.create(TENANT, PROJECT, childInput({ parentId: 'no-uuid' })),
      );
      expect(err.getStatus()).toBe(400);
      expect(err.details).toEqual([
        { path: 'id', message: 'El ID del padre debe ser un UUID válido' },
      ]);
    });

    it('valida el responsable antes de las reglas de la tarea', async () => {
      const err = await rejectionOf(
        service.create(
          TENANT,
          PROJECT,
          saveInput({ title: '', assigneeId: 'no-uuid' }),
        ),
      );
      expect(err.details).toEqual([
        { path: 'id', message: 'El responsable debe ser un UUID válido' },
      ]);
    });

    it('normaliza la descripción en blanco a null', async () => {
      repo.create.mockResolvedValue(task());
      await service.create(TENANT, PROJECT, saveInput({ description: '   ' }));
      expect(repo.create.mock.calls[0][2].description).toBeNull();
    });
  });

  describe('update', () => {
    it('responde 404 si el repositorio no encuentra la tarea', async () => {
      repo.update.mockResolvedValue(null);
      const err = await rejectionOf(
        service.update(TENANT, PROJECT, TASK, { status: 'completed' }),
      );
      expect(err.getStatus()).toBe(404);
      expect(err.code).toBe('NOT_FOUND');
      expect(err.message).toBe('La tarea no existe');
    });

    it('exige al menos un campo editable', async () => {
      const err = await rejectionOf(service.update(TENANT, PROJECT, TASK, {}));
      expect(err.getStatus()).toBe(400);
      expect(err.details).toEqual([
        { path: '', message: 'Debe enviar al menos un campo editable' },
      ]);
    });

    it.each<[keyof PatchInput, PatchInput, string]>([
      ['title', { title: null }, 'El título no puede ser nulo'],
      ['startDate', { startDate: null }, 'La fecha inicial no puede ser nula'],
      ['endDate', { endDate: null }, 'La fecha final no puede ser nula'],
      ['progressPct', { progressPct: null }, 'El progreso no puede ser nulo'],
      ['status', { status: null }, 'El estado no puede ser nulo'],
    ])('rechaza null en %s con 400', async (field, input, message) => {
      const err = await rejectionOf(
        service.update(TENANT, PROJECT, TASK, input),
      );
      expect(err.getStatus()).toBe(400);
      expect(err.details).toEqual([{ path: field, message }]);
      expect(repo.update).not.toHaveBeenCalled();
    });

    it('una fecha parcial no da 400: llega al repositorio (404 si no existe)', async () => {
      repo.update.mockResolvedValue(null);
      const err = await rejectionOf(
        service.update(TENANT, PROJECT, TASK, { startDate: '2026-01-05' }),
      );
      expect(err.getStatus()).toBe(404);
      expect(repo.update).toHaveBeenCalledOnce();
    });

    it('chapterName legado solo no da 400 y se trata como campo enviado', async () => {
      repo.update.mockResolvedValue(null);
      const err = await rejectionOf(
        service.update(TENANT, PROJECT, TASK, { chapterName: 'Estructura' }),
      );
      expect(err.getStatus()).toBe(404);
      const err2 = await rejectionOf(
        service.update(TENANT, PROJECT, TASK, { chapterName: null }),
      );
      expect(err2.getStatus()).toBe(404);
    });

    it('valida el progreso y el estado del PATCH sin recortar el estado', async () => {
      const progress = await rejectionOf(
        service.update(TENANT, PROJECT, TASK, { progressPct: 120 }),
      );
      expect(progress.details).toEqual([
        { path: 'progressPct', message: 'Debe estar entre 0 y 100' },
      ]);
      const status = await rejectionOf(
        service.update(TENANT, PROJECT, TASK, { status: ' completed' }),
      );
      expect(status.details).toEqual([
        { path: 'status', message: 'Estado no válido' },
      ]);
    });

    it('rechaza fechas invertidas cuando llegan ambas', async () => {
      const err = await rejectionOf(
        service.update(TENANT, PROJECT, TASK, {
          startDate: '2026-02-01',
          endDate: '2026-01-01',
        }),
      );
      expect(err.details).toEqual([
        {
          path: 'endDate',
          message: 'La fecha final debe ser mayor o igual a la inicial',
        },
      ]);
    });

    it.each<[string, PatchInput]>([
      ['solo responsable', { assigneeId: SAMPLE_USER_ID }],
      ['solo descripción', { description: 'Notas' }],
      ['limpiar responsable', { assigneeId: null }],
    ])('acepta %s', async (_name, input) => {
      const want = task({ id: 'task' });
      repo.update.mockResolvedValue(want);
      await expect(service.update(TENANT, PROJECT, TASK, input)).resolves.toBe(
        want,
      );
    });

    it('pasa el responsable canónico y conserva null para limpiar', async () => {
      repo.update.mockResolvedValue(task());
      await service.update(TENANT, PROJECT, TASK, {
        assigneeId: SAMPLE_USER_ID.toUpperCase(),
      });
      expect(repo.update.mock.calls[0][3].assigneeId).toBe(SAMPLE_USER_ID);
      await service.update(TENANT, PROJECT, TASK, { assigneeId: null });
      expect(repo.update.mock.calls[1][3].assigneeId).toBeNull();
    });
  });

  describe('delete', () => {
    it('propaga el 409 TASK_HAS_CHILDREN del repositorio', async () => {
      repo.delete.mockRejectedValue(
        new ApiError(409, 'TASK_HAS_CHILDREN', 'has children'),
      );
      const err = await rejectionOf(service.delete(TENANT, PROJECT, TASK));
      expect(err.getStatus()).toBe(409);
    });

    it('responde 404 si la tarea no existe', async () => {
      repo.delete.mockResolvedValue(false);
      const err = await rejectionOf(service.delete(TENANT, PROJECT, TASK));
      expect(err.getStatus()).toBe(404);
      expect(err.message).toBe('La tarea no existe');
    });

    it('resuelve sin valor si se borró', async () => {
      repo.delete.mockResolvedValue(true);
      await expect(
        service.delete(TENANT, PROJECT, TASK),
      ).resolves.toBeUndefined();
    });
  });

  describe('addComment', () => {
    it('rechaza un comentario en blanco sin llamar al repositorio', async () => {
      const err = await rejectionOf(
        service.addComment(TENANT, PROJECT, TASK, SAMPLE_USER_ID, {
          body: '  ',
        }),
      );
      expect(err.getStatus()).toBe(400);
      expect(repo.addComment).not.toHaveBeenCalled();
    });

    it('responde 404 si la tarea no existe', async () => {
      repo.addComment.mockResolvedValue(null);
      const err = await rejectionOf(
        service.addComment(TENANT, PROJECT, TASK, SAMPLE_USER_ID, {
          body: 'Hola',
        }),
      );
      expect(err.getStatus()).toBe(404);
    });

    it('pasa el cuerpo recortado y devuelve la tarea con el comentario', async () => {
      const want = task({
        comments: [
          {
            id: 'c',
            authorId: SAMPLE_USER_ID,
            authorName: 'Ana',
            body: 'Listo',
            createdAt: '2026-01-01T00:00:00.000Z',
          },
        ],
      });
      repo.addComment.mockResolvedValue(want);
      const got = await service.addComment(
        TENANT,
        PROJECT,
        TASK,
        SAMPLE_USER_ID,
        { body: ' Listo ' },
      );
      expect(repo.addComment.mock.calls[0]).toEqual([
        TENANT,
        PROJECT,
        TASK,
        SAMPLE_USER_ID,
        'Listo',
      ]);
      expect(got.comments).toHaveLength(1);
    });
  });

  describe('move', () => {
    it.each([
      ['estado vacío', { status: '' }, 'status', 'El estado es obligatorio'],
      [
        'estado desconocido',
        { status: 'archived' },
        'status',
        'Estado no válido',
      ],
      [
        'beforeId inválido',
        { status: 'pending', beforeId: 'not-a-uuid' },
        'id',
        'El ID de la tarjeta de referencia debe ser un UUID válido',
      ],
    ])('rechaza %s con 400', async (_name, input, path, message) => {
      const err = await rejectionOf(service.move(TENANT, PROJECT, TASK, input));
      expect(err.getStatus()).toBe(400);
      expect(err.details).toEqual([{ path, message }]);
      expect(repo.move).not.toHaveBeenCalled();
    });

    it('responde 404 si la tarea no existe', async () => {
      repo.move.mockResolvedValue(null);
      const err = await rejectionOf(
        service.move(TENANT, PROJECT, TASK, { status: 'completed' }),
      );
      expect(err.getStatus()).toBe(404);
    });

    it('devuelve el tablero que entrega el repositorio', async () => {
      const items = [task({ status: 'completed', position: 1 })];
      repo.move.mockResolvedValue(items);
      await expect(
        service.move(TENANT, PROJECT, TASK, { status: 'completed' }),
      ).resolves.toBe(items);
    });

    it('sin beforeId (null) envía null al repositorio', async () => {
      repo.move.mockResolvedValue([]);
      await service.move(TENANT, PROJECT, TASK, {
        status: 'pending',
        beforeId: null,
      });
      expect(repo.move.mock.calls[0][3]).toBeNull();
      expect(repo.move.mock.calls[0][4]).toBe('pending');
    });

    it('envía el beforeId canónico al repositorio', async () => {
      repo.move.mockResolvedValue([]);
      await service.move(TENANT, PROJECT, TASK, {
        status: 'completed',
        beforeId: '33333333-3333-4333-8333-333333333333',
      });
      expect(repo.move.mock.calls[0][3]).toBe(
        '33333333-3333-4333-8333-333333333333',
      );
    });
  });

  describe('list', () => {
    it('devuelve lo que entrega el repositorio', async () => {
      repo.list.mockResolvedValue([]);
      await expect(service.list(TENANT, PROJECT)).resolves.toEqual([]);
    });
  });
});
