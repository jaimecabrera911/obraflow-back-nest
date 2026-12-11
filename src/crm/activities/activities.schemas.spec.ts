import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { ApiError } from '../../common/http/api-error.js';
import { ZodValidationPipe } from '../../common/validation/zod-validation.pipe.js';
import {
  ACTIVITY_MESSAGES,
  completeActivitySchema,
  createActivitySchema,
  listActivitiesQuerySchema,
  toCreateActivityInput,
  toResultNotes,
} from './activities.schemas.js';

const CLIENT = 'a1d2c3b4-5e6f-4a7b-8c9d-0e1f2a3b4c5d';
const DEAL = '22222222-2222-4222-8222-222222222222';

/** Issues (path y message) que devuelve el pipe para un valor inválido. */
function issuesOf(
  schema: z.ZodType,
  value: unknown,
): { path: string; message: string }[] {
  try {
    new ZodValidationPipe(schema).transform(value);
  } catch (e) {
    const error = e as ApiError;
    expect(error).toBeInstanceOf(ApiError);
    expect(error.getStatus()).toBe(400);
    return (error.details as { path: string; message: string }[]) ?? [];
  }
  throw new Error('se esperaba un error de validación');
}

describe('createActivitySchema', () => {
  it('visita programada con clientId -> válida, con fecha en UTC', () => {
    const body = new ZodValidationPipe(createActivitySchema).transform({
      clientId: CLIENT,
      type: 'site_visit',
      title: '  Visita de levantamiento  ',
      scheduledAt: '2026-12-05T14:00:00.000+01:00',
    });
    expect(toCreateActivityInput(body!)).toEqual({
      dealId: null,
      clientId: CLIENT,
      type: 'site_visit',
      title: 'Visita de levantamiento',
      description: null,
      scheduledAt: '2026-12-05T13:00:00.000Z',
    });
  });

  it('(caso de crm_test.go) visita sin scheduledAt -> scheduledAt obligatorio', () => {
    expect(
      issuesOf(createActivitySchema, {
        clientId: CLIENT,
        type: 'site_visit',
        title: 'Visita',
      }),
    ).toEqual([
      { path: 'scheduledAt', message: ACTIVITY_MESSAGES.scheduledAtRequired },
    ]);
  });

  it('(caso de crm_test.go) sin clientId ni dealId -> vincular a cliente o trato', () => {
    expect(
      issuesOf(createActivitySchema, {
        type: 'note',
        title: 'Nota sin vinculo',
      }),
    ).toEqual([{ path: 'clientId', message: ACTIVITY_MESSAGES.link }]);
  });

  it('(caso de crm_test.go) nota válida con clientId -> válida', () => {
    expect(() =>
      new ZodValidationPipe(createActivitySchema).transform({
        clientId: CLIENT,
        type: 'note',
        title: 'Nota interna',
      }),
    ).not.toThrow();
  });

  it('fecha inválida en una llamada: primero el formato y luego la obligatoriedad', () => {
    expect(
      issuesOf(createActivitySchema, {
        clientId: CLIENT,
        type: 'call',
        title: 'Llamada',
        scheduledAt: 'mañana',
      }),
    ).toEqual([
      { path: 'scheduledAt', message: ACTIVITY_MESSAGES.scheduledAt },
      { path: 'scheduledAt', message: ACTIVITY_MESSAGES.scheduledAtRequired },
    ]);
  });

  it('tipo, título y descripción: mismo orden que Go', () => {
    expect(
      issuesOf(createActivitySchema, {
        clientId: CLIENT,
        type: 'otro',
        title: 'x',
        description: 'd'.repeat(5001),
      }),
    ).toEqual([
      { path: 'type', message: ACTIVITY_MESSAGES.type },
      { path: 'title', message: ACTIVITY_MESSAGES.title },
      { path: 'description', message: ACTIVITY_MESSAGES.description },
    ]);
  });

  it('dealId o clientId que no son UUID', () => {
    expect(
      issuesOf(createActivitySchema, {
        dealId: 'no-uuid',
        clientId: '',
        type: 'note',
        title: 'Nota',
      }),
    ).toEqual([
      { path: 'dealId', message: ACTIVITY_MESSAGES.dealId },
      { path: 'clientId', message: ACTIVITY_MESSAGES.clientId },
    ]);
  });

  it('dealId inválido no cuenta como "sin vínculo" (Go mira el valor crudo)', () => {
    expect(
      issuesOf(createActivitySchema, {
        dealId: 'no-uuid',
        type: 'note',
        title: 'Nota',
      }),
    ).toEqual([{ path: 'dealId', message: ACTIVITY_MESSAGES.dealId }]);
  });
});

describe('completeActivitySchema', () => {
  it('sin cuerpo (undefined) -> resultNotes null', () => {
    const body = new ZodValidationPipe(completeActivitySchema, {
      allowEmptyBody: true,
    }).transform(undefined);
    expect(toResultNotes(body)).toBeNull();
  });

  it('notas de resultado recortadas y con límite de 2000', () => {
    const body = new ZodValidationPipe(completeActivitySchema).transform({
      resultNotes: '  Terreno verificado  ',
    });
    expect(toResultNotes(body)).toBe('Terreno verificado');
    expect(
      issuesOf(completeActivitySchema, { resultNotes: 'n'.repeat(2001) }),
    ).toEqual([
      { path: 'resultNotes', message: ACTIVITY_MESSAGES.resultNotes },
    ]);
  });
});

describe('listActivitiesQuerySchema', () => {
  it('sin parámetros: página 1, límite 20 y sin filtros', () => {
    const query = new ZodValidationPipe(listActivitiesQuerySchema).transform(
      {},
    );
    expect(query).toEqual({ page: 1, limit: 20 });
  });

  it('valores repetidos usan el primero, como url.Values.Get de Go', () => {
    const query = new ZodValidationPipe(listActivitiesQuerySchema).transform({
      dealId: [DEAL, 'otro'],
      status: 'pending',
    });
    expect(query?.dealId).toBe(DEAL);
  });

  it('errores en el orden de Go: dealId, type, status, page, limit', () => {
    expect(
      issuesOf(listActivitiesQuerySchema, {
        dealId: 'x',
        type: 'desconocido',
        status: 'todas',
        page: '0',
        limit: '101',
      }),
    ).toEqual([
      { path: 'dealId', message: ACTIVITY_MESSAGES.dealId },
      { path: 'type', message: ACTIVITY_MESSAGES.type },
      { path: 'status', message: ACTIVITY_MESSAGES.status },
      { path: 'page', message: 'La página debe ser un entero positivo' },
      { path: 'limit', message: 'El límite debe estar entre 1 y 100' },
    ]);
  });
});
