import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { ApiError } from '../../common/http/api-error.js';
import { ZodValidationPipe } from '../../common/validation/zod-validation.pipe.js';
import {
  CREATE_DEAL_JSON_TYPES,
  CreateDealBodySchema,
  DEAL_MESSAGES,
  JsonBodyTypesPipe,
  KanbanQuerySchema,
  ListDealsQuerySchema,
  MOVE_STAGE_JSON_TYPES,
  MoveStageBodySchema,
  UPDATE_DEAL_JSON_TYPES,
  UpdateDealBodySchema,
  type JsonKind,
} from './deals.schemas.js';
import { parseIsoUtc } from '../shared/validation.js';

const CLIENT = '6F1E2D3C-4B5A-4978-8A9B-0C1D2E3F4A5B';
const BRANCH = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const USER = '11111111-2222-4333-8444-555555555555';

/** Ejecuta el pipe de tipos JSON (si aplica) y luego el zod, como en el controlador. */
function parse<S extends z.ZodType>(
  schema: S,
  value: unknown,
  kinds?: Record<string, JsonKind>,
): unknown {
  let input = value;
  if (kinds) input = new JsonBodyTypesPipe(kinds).transform(input);
  return new ZodValidationPipe(schema).transform(input);
}

function errorOf(fn: () => unknown): ApiError {
  try {
    fn();
  } catch (e) {
    return e as ApiError;
  }
  throw new Error('se esperaba un error');
}

const issues = (fn: () => unknown) => errorOf(fn).details;

const validCreate = { clientId: CLIENT, title: 'Edificio Mirador' };

describe('CreateDealBodySchema', () => {
  it('cuerpo sin campos obligatorios: issues en el orden de createDeal de Go', () => {
    expect(
      issues(() => parse(CreateDealBodySchema, {}, CREATE_DEAL_JSON_TYPES)),
    ).toEqual([
      { path: 'clientId', message: DEAL_MESSAGES.clientId },
      { path: 'title', message: DEAL_MESSAGES.title },
    ]);
  });

  it('acepta el cuerpo mínimo y deja los opcionales sin valor', () => {
    const out = parse(CreateDealBodySchema, validCreate) as Record<
      string,
      unknown
    >;
    expect(out).toMatchObject({
      clientId: CLIENT.toLowerCase(),
      title: 'Edificio Mirador',
    });
    expect(out.branchId).toBeUndefined();
    expect(out.stage).toBeUndefined();
    expect(out.lostReason).toBeUndefined();
  });

  it('título: se recorta y mide 2..150 caracteres', () => {
    expect(
      issues(() =>
        parse(CreateDealBodySchema, { ...validCreate, title: '  A ' }),
      ),
    ).toEqual([{ path: 'title', message: DEAL_MESSAGES.title }]);
    expect(
      (
        parse(CreateDealBodySchema, { ...validCreate, title: '  Ab ' }) as {
          title: string;
        }
      ).title,
    ).toBe('Ab');
    expect(
      parse(CreateDealBodySchema, { ...validCreate, title: 'x'.repeat(150) }),
    ).toBeTruthy();
    expect(
      issues(() =>
        parse(CreateDealBodySchema, { ...validCreate, title: 'x'.repeat(151) }),
      ),
    ).toEqual([{ path: 'title', message: DEAL_MESSAGES.title }]);
  });

  it('clientId inválido o nulo -> mensaje de UUID; forma canónica en minúsculas', () => {
    expect(
      issues(() =>
        parse(CreateDealBodySchema, { ...validCreate, clientId: 'abc' }),
      ),
    ).toEqual([{ path: 'clientId', message: DEAL_MESSAGES.clientId }]);
    expect(
      issues(() =>
        parse(CreateDealBodySchema, { ...validCreate, clientId: null }),
      ),
    ).toEqual([{ path: 'clientId', message: DEAL_MESSAGES.clientId }]);
    expect(
      (
        parse(CreateDealBodySchema, { ...validCreate, clientId: CLIENT }) as {
          clientId: string;
        }
      ).clientId,
    ).toBe(CLIENT.toLowerCase());
  });

  it('branchId: "" es inválido; null equivale a no enviarlo (hereda del cliente)', () => {
    expect(
      issues(() =>
        parse(CreateDealBodySchema, { ...validCreate, branchId: '' }),
      ),
    ).toEqual([{ path: 'branchId', message: DEAL_MESSAGES.branchId }]);
    const out = parse(CreateDealBodySchema, {
      ...validCreate,
      branchId: null,
    }) as {
      branchId?: string;
    };
    expect(out.branchId).toBeUndefined();
  });

  it('stage: solo las 7 etapas; null = por defecto', () => {
    expect(
      issues(() =>
        parse(CreateDealBodySchema, { ...validCreate, stage: 'foo' }),
      ),
    ).toEqual([{ path: 'stage', message: DEAL_MESSAGES.stage }]);
    expect(
      (
        parse(CreateDealBodySchema, { ...validCreate, stage: 'won' }) as {
          stage: string;
        }
      ).stage,
    ).toBe('won');
    expect(
      (
        parse(CreateDealBodySchema, { ...validCreate, stage: null }) as {
          stage?: string;
        }
      ).stage,
    ).toBeUndefined();
  });

  it('currency: 3 letras, se pasa a mayúsculas', () => {
    expect(
      (
        parse(CreateDealBodySchema, { ...validCreate, currency: ' usd ' }) as {
          currency: string;
        }
      ).currency,
    ).toBe('USD');
    expect(
      issues(() =>
        parse(CreateDealBodySchema, { ...validCreate, currency: 'US' }),
      ),
    ).toEqual([{ path: 'currency', message: DEAL_MESSAGES.currency }]);
  });

  it('estimatedValue: entero no negativo; un no entero es JSON inválido (como Go)', () => {
    expect(
      issues(() =>
        parse(CreateDealBodySchema, { ...validCreate, estimatedValue: -1 }),
      ),
    ).toEqual([
      { path: 'estimatedValue', message: DEAL_MESSAGES.estimatedValue },
    ]);
    expect(
      issues(() =>
        parse(
          CreateDealBodySchema,
          { ...validCreate, estimatedValue: 1.5 },
          CREATE_DEAL_JSON_TYPES,
        ),
      ),
    ).toEqual([{ path: '', message: DEAL_MESSAGES.json }]);
  });

  it('expectedCloseDate: ISO 8601 con zona, normalizado a UTC', () => {
    const at = (value: string) =>
      (
        parse(CreateDealBodySchema, {
          ...validCreate,
          expectedCloseDate: value,
        }) as {
          expectedCloseDate: string | null;
        }
      ).expectedCloseDate;
    expect(at('2026-12-31T00:00:00.000Z')).toBe('2026-12-31T00:00:00.000Z');
    expect(at('2026-12-31T01:00:00+01:00')).toBe('2026-12-31T00:00:00Z');
    expect(at('2026-12-31T00:00:00.123456789Z')).toBe(
      '2026-12-31T00:00:00.123456Z',
    );
    expect(at(' 2026-12-31T00:00:00Z ')).toBe('2026-12-31T00:00:00Z');
    expect(
      issues(() =>
        parse(CreateDealBodySchema, {
          ...validCreate,
          expectedCloseDate: '2026-12-31',
        }),
      ),
    ).toEqual([
      { path: 'expectedCloseDate', message: DEAL_MESSAGES.expectedCloseDate },
    ]);
    expect(
      issues(() =>
        parse(CreateDealBodySchema, {
          ...validCreate,
          expectedCloseDate: '2026-02-30T00:00:00Z',
        }),
      ),
    ).toEqual([
      { path: 'expectedCloseDate', message: DEAL_MESSAGES.expectedCloseDate },
    ]);
  });

  it('assignedUserId: UUID o null; notes: máximo 10000 caracteres', () => {
    expect(
      issues(() =>
        parse(CreateDealBodySchema, { ...validCreate, assignedUserId: 'nope' }),
      ),
    ).toEqual([
      { path: 'assignedUserId', message: DEAL_MESSAGES.assignedUserId },
    ]);
    expect(
      (
        parse(CreateDealBodySchema, {
          ...validCreate,
          assignedUserId: USER,
        }) as { assignedUserId: string }
      ).assignedUserId,
    ).toBe(USER);
    expect(
      (
        parse(CreateDealBodySchema, { ...validCreate, notes: '  ' }) as {
          notes: string;
        }
      ).notes,
    ).toBe('');
    expect(
      issues(() =>
        parse(CreateDealBodySchema, {
          ...validCreate,
          notes: 'x'.repeat(10001),
        }),
      ),
    ).toEqual([{ path: 'notes', message: DEAL_MESSAGES.notes }]);
  });

  it('lostReason: 5..500 caracteres aunque la etapa no sea lost', () => {
    expect(
      issues(() =>
        parse(CreateDealBodySchema, { ...validCreate, lostReason: 'abcd' }),
      ),
    ).toEqual([{ path: 'lostReason', message: DEAL_MESSAGES.lostReason }]);
    expect(
      (
        parse(CreateDealBodySchema, { ...validCreate, lostReason: null }) as {
          lostReason?: string;
        }
      ).lostReason,
    ).toBeUndefined();
  });

  it('tipo incorrecto en cualquier campo: JSON inválido en path vacío (json.Unmarshal de Go)', () => {
    expect(
      issues(() =>
        parse(
          CreateDealBodySchema,
          { ...validCreate, title: 5 },
          CREATE_DEAL_JSON_TYPES,
        ),
      ),
    ).toEqual([{ path: '', message: DEAL_MESSAGES.json }]);
    expect(
      issues(() =>
        parse(CreateDealBodySchema, [validCreate], CREATE_DEAL_JSON_TYPES),
      ),
    ).toEqual([{ path: '', message: DEAL_MESSAGES.json }]);
  });
});

describe('UpdateDealBodySchema (PATCH)', () => {
  const EMPTY = [{ path: '', message: DEAL_MESSAGES.emptyUpdate }];

  it('sin ningún campo presente: 400 "al menos un campo" (también con todos null)', () => {
    expect(
      issues(() => parse(UpdateDealBodySchema, {}, UPDATE_DEAL_JSON_TYPES)),
    ).toEqual(EMPTY);
    expect(
      issues(() =>
        parse(
          UpdateDealBodySchema,
          { title: null, stage: null },
          UPDATE_DEAL_JSON_TYPES,
        ),
      ),
    ).toEqual(EMPTY);
  });

  it('null en Optional[T] cuenta como presente (poner NULL); ausente no toca', () => {
    expect(
      parse(UpdateDealBodySchema, { expectedCloseDate: null }),
    ).toMatchObject({
      expectedCloseDate: null,
    });
    expect(parse(UpdateDealBodySchema, { assignedUserId: null })).toMatchObject(
      {
        assignedUserId: null,
      },
    );
    expect(parse(UpdateDealBodySchema, { notes: null })).toMatchObject({
      notes: null,
    });
    const out = parse(UpdateDealBodySchema, { title: 'Nuevo' }) as Record<
      string,
      unknown
    >;
    expect(out.expectedCloseDate).toBeUndefined();
    expect(out.notes).toBeUndefined();
  });

  it('un campo presente pero inválido da su issue, no el de "al menos un campo"', () => {
    expect(issues(() => parse(UpdateDealBodySchema, { title: 'A' }))).toEqual([
      { path: 'title', message: DEAL_MESSAGES.title },
    ]);
  });
});

describe('MoveStageBodySchema', () => {
  it('stage ausente o nula -> "La etapa no es válida"', () => {
    expect(
      issues(() => parse(MoveStageBodySchema, {}, MOVE_STAGE_JSON_TYPES)),
    ).toEqual([{ path: 'stage', message: DEAL_MESSAGES.stage }]);
    expect(
      issues(() =>
        parse(MoveStageBodySchema, { stage: null }, MOVE_STAGE_JSON_TYPES),
      ),
    ).toEqual([{ path: 'stage', message: DEAL_MESSAGES.stage }]);
  });

  it('lostReason de 1..4 caracteres -> issue; la falta de motivo en lost la valida el servicio', () => {
    expect(
      issues(() =>
        parse(MoveStageBodySchema, { stage: 'lost', lostReason: 'abc' }),
      ),
    ).toEqual([{ path: 'lostReason', message: DEAL_MESSAGES.lostReason }]);
    expect(parse(MoveStageBodySchema, { stage: 'lost' })).toMatchObject({
      stage: 'lost',
    });
  });
});

describe('ListDealsQuerySchema', () => {
  it('sin parámetros: valores por defecto de Go', () => {
    expect(parse(ListDealsQuerySchema, {})).toEqual({
      search: '',
      sort: 'createdAt',
      order: 'desc',
      page: 1,
      limit: 20,
    });
  });

  it('page y limit: enteros (con signo permitido, como Atoi); page > 0, limit 1..100', () => {
    expect(
      parse(ListDealsQuerySchema, { page: '+2', limit: '100' }),
    ).toMatchObject({
      page: 2,
      limit: 100,
    });
    expect(
      issues(() => parse(ListDealsQuerySchema, { page: '0', limit: '101' })),
    ).toEqual([
      { path: 'page', message: 'La página debe ser un entero positivo' },
      { path: 'limit', message: 'El límite debe estar entre 1 y 100' },
    ]);
    expect(
      issues(() => parse(ListDealsQuerySchema, { page: 'abc', limit: '0' })),
    ).toEqual([
      { path: 'page', message: 'La página debe ser un entero positivo' },
      { path: 'limit', message: 'El límite debe estar entre 1 y 100' },
    ]);
  });

  it('sort y order: valores cerrados; order distingue mayúsculas', () => {
    expect(issues(() => parse(ListDealsQuerySchema, { sort: 'foo' }))).toEqual([
      { path: 'sort', message: DEAL_MESSAGES.sort },
    ]);
    expect(issues(() => parse(ListDealsQuerySchema, { order: 'ASC' }))).toEqual(
      [{ path: 'order', message: DEAL_MESSAGES.order }],
    );
    expect(
      parse(ListDealsQuerySchema, { sort: 'estimatedValue', order: 'asc' }),
    ).toMatchObject({
      sort: 'estimatedValue',
      order: 'asc',
    });
  });

  it('filtros: stage válida, UUIDs válidos, search recortado y máx. 100 caracteres', () => {
    expect(issues(() => parse(ListDealsQuerySchema, { stage: 'x' }))).toEqual([
      { path: 'stage', message: DEAL_MESSAGES.stage },
    ]);
    expect(
      issues(() => parse(ListDealsQuerySchema, { branchId: 'no-uuid' })),
    ).toEqual([{ path: 'branchId', message: DEAL_MESSAGES.branchId }]);
    expect(parse(ListDealsQuerySchema, { search: '   ' })).toMatchObject({
      search: '',
    });
    expect(parse(ListDealsQuerySchema, { search: '  abc ' })).toMatchObject({
      search: 'abc',
    });
    expect(
      issues(() => parse(ListDealsQuerySchema, { search: 'x'.repeat(101) })),
    ).toEqual([{ path: 'search', message: DEAL_MESSAGES.search }]);
  });

  it('parámetro repetido usa el primero; un valor no textual cuenta como ausente', () => {
    expect(
      parse(ListDealsQuerySchema, { branchId: [BRANCH, 'bad'] }),
    ).toMatchObject({
      branchId: BRANCH,
    });
    expect(parse(ListDealsQuerySchema, { search: { a: '1' } })).toMatchObject({
      search: '',
    });
  });

  it('issues en el orden de listDeals de Go', () => {
    expect(
      issues(() =>
        parse(ListDealsQuerySchema, {
          branchId: 'x',
          sort: 'y',
          page: '0',
          limit: '999',
        }),
      ),
    ).toEqual([
      { path: 'branchId', message: DEAL_MESSAGES.branchId },
      { path: 'sort', message: DEAL_MESSAGES.sort },
      { path: 'page', message: 'La página debe ser un entero positivo' },
      { path: 'limit', message: 'El límite debe estar entre 1 y 100' },
    ]);
  });
});

describe('KanbanQuerySchema', () => {
  it('branchId opcional, pero si viene debe ser UUID', () => {
    expect(parse(KanbanQuerySchema, {})).toEqual({});
    expect(issues(() => parse(KanbanQuerySchema, { branchId: 'x' }))).toEqual([
      { path: 'branchId', message: DEAL_MESSAGES.branchId },
    ]);
  });
});

describe('JsonBodyTypesPipe', () => {
  const kinds: Record<string, JsonKind> = {
    title: 'string',
    estimatedValue: 'integer',
  };

  it('cuerpo vacío pasa sin tocar (lo rechaza el zod pipe con "Cuerpo JSON requerido")', () => {
    expect(new JsonBodyTypesPipe(kinds).transform(undefined)).toBeUndefined();
  });

  it('null y ausentes son válidos; un tipo distinto o un array no', () => {
    expect(new JsonBodyTypesPipe(kinds).transform({ title: null })).toEqual({
      title: null,
    });
    expect(() =>
      new JsonBodyTypesPipe(kinds).transform({ estimatedValue: '5' }),
    ).toThrow(ApiError);
    expect(() =>
      new JsonBodyTypesPipe(kinds).transform({ estimatedValue: 1.5 }),
    ).toThrow(ApiError);
    expect(() => new JsonBodyTypesPipe(kinds).transform(['x'])).toThrow(
      ApiError,
    );
  });
});

describe('parseIsoUtc', () => {
  it('equivale a time.Parse(RFC3339Nano) normalizado a UTC; rechaza fechas inexistentes', () => {
    expect(parseIsoUtc('2026-12-31T23:30:00-02:00')).toBe(
      '2027-01-01T01:30:00Z',
    );
    expect(parseIsoUtc('2028-02-29T12:00:00Z')).toBe('2028-02-29T12:00:00Z');
    expect(parseIsoUtc('2027-02-29T12:00:00Z')).toBeNull();
    expect(parseIsoUtc('2026-12-31T24:00:00Z')).toBeNull();
    expect(parseIsoUtc('2026-12-31 10:00:00Z')).toBeNull();
  });
});
