import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../common/http/api-error.js';
import { ZodValidationPipe } from '../common/validation/zod-validation.pipe.js';
import { DatabaseService } from '../database/database.service.js';
import { AuthContext } from '../security/auth-context.js';
import { BudgetsController } from './budgets.controller.js';
import {
  BUDGET_ID_MESSAGE,
  BudgetCreatePipes,
  BudgetUpdatePipes,
  ListBudgetsQuery,
} from './budgets.dto.js';
import { BudgetsRepository } from './budgets.repository.js';
import { BudgetsService } from './budgets.service.js';

const BUDGET_ID = '33333333-3333-4333-8333-333333333333';
const DEAL_ID = 'f7a8b9c0-1d2e-4f3a-8b4c-5d6e7f8a9b0c';
const TENANT = 'tenant-1';
const auth = new AuthContext('u1', TENANT, 's1', 'r1', new Set(['budgets.margins.view']));

function fakeDb() {
  const query = vi.fn();
  const txQuery = vi.fn();
  const transaction = vi.fn(
    async (fn: (tx: { query: typeof txQuery }) => Promise<unknown>) =>
      fn({ query: txQuery }),
  );
  const db = { query, transaction } as unknown as DatabaseService;
  return { db, query, txQuery, transaction };
}

const rows = (list: unknown[], rowCount = list.length) =>
  ({ rows: list, rowCount }) as never;

function build(db: DatabaseService) {
  const service = new BudgetsService(new BudgetsRepository(db));
  return new BudgetsController(service);
}

function budgetRow(overrides: Record<string, unknown> = {}) {
  return {
    id: BUDGET_ID,
    lead_id: DEAL_ID,
    deal_id: DEAL_ID,
    client_name: 'Mariana Silva',
    title: 'Presupuesto Cocina - Mariana',
    version: 1,
    status: 'draft',
    tax_scheme: 'aiu',
    admin_percentage: 10,
    contingency_percentage: 5,
    utility_percentage: 5,
    vat_percentage: 19,
    seller_commission_percentage: 3,
    seller_name: null,
    chapters: [],
    signature: null,
    created_at: '2026-12-10 09:22:31.123456+00',
    updated_at: '2026-12-10 09:22:31+00',
    ...overrides,
  };
}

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

describe('budgets: validación del body (zod en español y orden de issues de Go)', () => {
  it('título y cliente cortos: 400 con mensajes de Go', async () => {
    const error = await errorOf(() =>
      runPipes(BudgetCreatePipes, { title: 'A', clientName: '' }),
    );
    expect(error.getStatus()).toBe(400);
    expect(error.details).toEqual([
      {
        path: 'title',
        message: 'El título debe tener entre 2 y 200 caracteres',
      },
      {
        path: 'clientName',
        message: 'El nombre del cliente debe tener entre 2 y 150 caracteres',
      },
    ]);
  });

  it('porcentaje mayor que 100 -> issue en el campo', async () => {
    const error = await errorOf(() =>
      runPipes(BudgetCreatePipes, {
        title: 'Cocina Integral',
        clientName: 'Mariana',
        adminPercentage: 150,
      }),
    );
    expect(error.details).toEqual([
      {
        path: 'adminPercentage',
        message: 'El porcentaje debe estar entre 0 y 100',
      },
    ]);
  });

  it('estado y esquema tributario inválidos, sellerName largo, chapters y signature no válidos', async () => {
    const error = await errorOf(() =>
      runPipes(BudgetUpdatePipes, {
        title: 'Cocina Integral',
        clientName: 'Mariana',
        status: 'cancelled',
        taxScheme: 'xyz',
        sellerName: 'x'.repeat(121),
        chapters: { no: 'arreglo' },
        signature: [1, 2],
      }),
    );
    expect(error.details).toEqual([
      {
        path: 'status',
        message: 'Estado inválido; use draft, sent, approved o frozen',
      },
      {
        path: 'taxScheme',
        message: 'Esquema tributario inválido; use aiu, iva o exempt',
      },
      {
        path: 'sellerName',
        message: 'El nombre del asesor no puede superar 120 caracteres',
      },
      { path: 'chapters', message: 'chapters debe ser un arreglo JSON válido' },
      {
        path: 'signature',
        message: 'signature debe ser un objeto JSON válido',
      },
    ]);
  });

  it('tipo incorrecto en un porcentaje -> "JSON inválido" con path vacío', async () => {
    const error = await errorOf(() =>
      runPipes(BudgetCreatePipes, {
        title: 'Cocina Integral',
        clientName: 'Mariana',
        adminPercentage: '10',
      }),
    );
    expect(error.details).toEqual([{ path: '', message: 'JSON inválido' }]);
  });

  it('valores por defecto como en Go: status draft, aiu, porcentajes 10/5/5/19/3, version 1', () => {
    const input = runPipes(BudgetCreatePipes, {
      title: 'Cocina Integral',
      clientName: 'Mariana',
    }) as Record<string, unknown>;
    expect(input).toMatchObject({
      version: 1,
      status: 'draft',
      taxScheme: 'aiu',
      adminPercentage: 10,
      contingencyPercentage: 5,
      utilityPercentage: 5,
      vatPercentage: 19,
      sellerCommissionPercentage: 3,
      sellerName: null,
      chapters: [],
      signature: null,
      dealId: null,
    });
  });

  it('id inválido en POST da issue "id"; en PUT se ignora', async () => {
    const raw = {
      id: 'no-uuid',
      title: 'Cocina Integral',
      clientName: 'Mariana',
    };
    const error = await errorOf(() => runPipes(BudgetCreatePipes, raw));
    expect(error.details).toEqual([{ path: 'id', message: BUDGET_ID_MESSAGE }]);
    expect(() => runPipes(BudgetUpdatePipes, raw)).not.toThrow();
  });

  it('query: search de más de 100 caracteres', async () => {
    const error = await errorOf(() =>
      runPipes([new ZodValidationPipe(ListBudgetsQuery)], {
        search: 'a'.repeat(101),
      }),
    );
    expect(error.details).toEqual([
      {
        path: 'search',
        message: 'La búsqueda no puede superar 100 caracteres',
      },
    ]);
  });
});

describe('budgets: CRUD (portado de budgets_test.go)', () => {
  it('create: trato de otro tenant -> 404', async () => {
    const { db, query } = fakeDb();
    query.mockResolvedValueOnce(rows([{ exists: false }]));
    const body = runPipes(BudgetCreatePipes, {
      leadId: DEAL_ID,
      title: 'Remodelación Cocina',
      clientName: 'Mariana Silva',
    });
    const error = await errorOf(() => build(db).create(auth, body as never));
    expect(error.getStatus()).toBe(404);
    expect(error.message).toBe('El trato asociado no existe');
  });

  it('create OK: 201 en draft con taxScheme aiu, sin tocar proyectos', async () => {
    const { db, query, txQuery } = fakeDb();
    query.mockResolvedValueOnce(rows([{ exists: true }]));
    txQuery.mockResolvedValueOnce(rows([{ seq: 1 }])); // consecutivo PRE
    txQuery.mockResolvedValueOnce(rows([budgetRow()]));
    const body = runPipes(BudgetCreatePipes, {
      id: BUDGET_ID,
      leadId: DEAL_ID,
      title: 'Presupuesto Cocina - Mariana',
      clientName: 'Mariana Silva',
      taxScheme: 'aiu',
      chapters: [
        { id: 'ch_1', order_index: 1, name: '01. Preliminares', items: [] },
      ],
    });
    const out = await build(db).create(auth, body as never);
    expect(out.id).toBe(BUDGET_ID);
    expect(out.dealId).toBe(DEAL_ID);
    expect(out.status).toBe('draft');
    expect(out.taxScheme).toBe('aiu');
    expect(query).toHaveBeenCalledTimes(1); // solo el trato: un borrador no crea obra
    expect(txQuery).toHaveBeenCalledTimes(2);
    expect(txQuery.mock.calls[1][0]).toContain('INSERT INTO budgets');
    expect(txQuery.mock.calls[1][1]).toContain('PRE000001');
  });

  it('create: id duplicado -> 409 CONFLICT', async () => {
    const { db, txQuery } = fakeDb();
    txQuery.mockResolvedValueOnce(rows([{ seq: 1 }]));
    txQuery.mockRejectedValueOnce(
      Object.assign(new Error('dup'), { code: '23505' }),
    );
    const body = runPipes(BudgetCreatePipes, {
      title: 'Cocina Integral',
      clientName: 'Mariana',
    });
    const error = await errorOf(() => build(db).create(auth, body as never));
    expect(error.getStatus()).toBe(409);
    expect(error.message).toBe('Ya existe un presupuesto con ese ID');
  });

  it('list: { data: [] } siempre como array', async () => {
    const { db, query } = fakeDb();
    query.mockResolvedValueOnce(rows([]));
    await expect(
      build(db).list(auth, { dealId: '', search: '' }),
    ).resolves.toEqual({
      data: [],
    });
  });

  it('get: inexistente -> 404', async () => {
    const { db, query } = fakeDb();
    query.mockResolvedValueOnce(rows([]));
    const error = await errorOf(() => build(db).get(auth, BUDGET_ID));
    expect(error.getStatus()).toBe(404);
    expect(error.message).toBe('El presupuesto no existe');
  });

  it('update aprobado con firma: 200 y se crea la obra una sola vez', async () => {
    const { db, query, txQuery, transaction } = fakeDb();
    query.mockResolvedValueOnce(rows([{ exists: true }])); // trato
    txQuery.mockResolvedValueOnce(rows([{ proposal_code: 'PRO000001' }])); // ya tiene consecutivo
    txQuery.mockResolvedValueOnce(
      rows([
        budgetRow({
          title: 'Cocina v2',
          status: 'approved',
          tax_scheme: 'iva',
          chapters: [],
          signature: { signer_name: 'Mariana', signature_png_base64: 'data:image/png;base64,AA', terms_accepted: true },
        }),
      ]),
    );
    query.mockResolvedValueOnce(rows([{ exists: false }])); // no hay obra todavía
    txQuery.mockResolvedValueOnce(rows([])); // cliente del trato: sin datos
    txQuery.mockResolvedValueOnce(rows([{ project_number: 7 }])); // consecutivo de obra
    txQuery.mockResolvedValueOnce(rows([{ id: 'p1' }])); // INSERT projects

    const body = {
      leadId: DEAL_ID,
      title: 'Cocina v2',
      clientName: 'Mariana Silva',
      version: 2,
      status: 'approved',
      taxScheme: 'iva',
      chapters: [],
      signature: { signer_name: 'Mariana', signature_png_base64: 'data:image/png;base64,AA', terms_accepted: true },
    };
    const out = await build(db).update(auth, BUDGET_ID, body as never);
    expect(out.status).toBe('approved');
    expect(out.signature).toEqual({
      signer_name: 'Mariana',
      signature_png_base64: 'data:image/png;base64,AA',
      terms_accepted: true,
    });
    expect(transaction).toHaveBeenCalledTimes(2); // guardar y crear la obra
    expect(txQuery.mock.calls[4][1]).toEqual([
      TENANT,
      BUDGET_ID,
      'P0000007',
      'Cocina v2',
      'Dirección por confirmar',
      'Mariana Silva',
      0,
      null, // client_id
      null, // branch_id
    ]);
  });

  it('update inexistente -> 404', async () => {
    const { db, query, txQuery } = fakeDb();
    txQuery.mockResolvedValueOnce(rows([])); // UPDATE
    query.mockResolvedValueOnce(rows([])); // findById
    const body = {
      title: 'Cocina v2',
      clientName: 'Mariana',
    };
    const error = await errorOf(() =>
      build(db).update(auth, BUDGET_ID, body as never),
    );
    expect(error.getStatus()).toBe(404);
  });

  it('delete: 204 si borra y 404 si no existe', async () => {
    const { db, query } = fakeDb();
    query.mockResolvedValueOnce(rows([], 1));
    await expect(build(db).delete(auth, BUDGET_ID)).resolves.toBeUndefined();
    query.mockResolvedValueOnce(rows([], 0));
    query.mockResolvedValueOnce(rows([])); // findById
    const error = await errorOf(() => build(db).delete(auth, BUDGET_ID));
    expect(error.getStatus()).toBe(404);
    expect(error.message).toBe('El presupuesto no existe');
  });

  it('RN-004: aprobado y firmado no se edita ni se elimina -> 409 BUDGET_LOCKED', async () => {
    const { db, query, txQuery } = fakeDb();
    txQuery.mockResolvedValueOnce(rows([])); // UPDATE no toca filas aprobadas
    query.mockResolvedValueOnce(rows([budgetRow({ status: 'approved' })])); // findById
    const body = { title: 'Cocina v3', clientName: 'Mariana' };
    const err = await errorOf(() => build(db).update(auth, BUDGET_ID, body as never));
    expect(err.getStatus()).toBe(409);
    expect((err as { code?: string }).code).toBe('BUDGET_LOCKED');

    query.mockResolvedValueOnce(rows([], 0)); // DELETE
    query.mockResolvedValueOnce(rows([budgetRow({ status: 'frozen' })])); // findById
    const del = await errorOf(() => build(db).delete(auth, BUDGET_ID));
    expect(del.getStatus()).toBe(409);
  });
});

describe('budgets: obra al aprobar (cálculo de costos de EnsureProjectForApprovedBudget)', () => {
  it('initial_budget es el costo directo truncado; cada capítulo suma su base; orden por índice o posición', async () => {
    const { db, query, txQuery } = fakeDb();
    query.mockResolvedValueOnce(rows([{ exists: false }]));
    txQuery.mockResolvedValueOnce(rows([{ project_number: 1 }]));
    txQuery.mockResolvedValueOnce(rows([{ id: 'p1' }]));
    txQuery.mockResolvedValue(rows([]));

    const chapters = [
      {
        name: '01. Preliminares',
        orderIndex: 1,
        items: [
          { quantity: 2.5, unitCostInternal: 100 },
          { quantity: 1, unit_cost_internal: 0.5 },
        ],
      },
      {
        name: '02. Estructura',
        order_index: 0,
        items: [{ quantity: 3, unitCostInternal: 0, unit_cost_internal: 7 }],
      },
    ];
    const repo = new BudgetsRepository(db);
    await repo.ensureProjectForApprovedBudget(TENANT, {
      id: BUDGET_ID,
      clientName: 'Mariana',
      title: 'Obra',
      chapters,
      status: 'frozen',
    } as never);

    // 2.5*100 + 1*0.5 + 3*7 = 271.5 -> 271
    expect(txQuery.mock.calls[1][1]?.[6]).toBe(271);
    // capítulo 1: base 250.5 y orden 1; capítulo 2: base 21 y orden 2 (idx + 1)
    expect(txQuery.mock.calls[2][1]).toEqual([
      TENANT,
      'p1',
      1,
      '01. Preliminares',
      250.5,
    ]);
    expect(txQuery.mock.calls[3][1]).toEqual([
      TENANT,
      'p1',
      2,
      '02. Estructura',
      21,
    ]);
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('borrador o sin obra previa: no crea obra si ya existe', async () => {
    const { db, query, transaction } = fakeDb();
    const repo = new BudgetsRepository(db);
    await repo.ensureProjectForApprovedBudget(TENANT, {
      status: 'draft',
    } as never);
    expect(query).not.toHaveBeenCalled();

    query.mockResolvedValueOnce(rows([{ exists: true }]));
    await repo.ensureProjectForApprovedBudget(TENANT, {
      id: BUDGET_ID,
      status: 'approved',
      chapters: [],
    } as never);
    expect(transaction).not.toHaveBeenCalled();
  });
});

describe('budgets: aprobar exige firma (RN-004)', () => {
  it.each([
    ['approved', undefined],
    ['frozen', undefined],
    ['approved', { signer_name: 'Ana' }],
    ['approved', { signer_name: ' ', signature_png_base64: 'data:x' }],
  ])('%s con firma %j -> 400 SIGNATURE_REQUIRED sin tocar la base', async (status, signature) => {
    const { db, query, transaction } = fakeDb();
    const body = runPipes(BudgetUpdatePipes, {
      title: 'Cocina Integral',
      clientName: 'Mariana',
      status,
      signature,
    });
    const controller = build(db);
    for (const call of [
      () => controller.create(auth, body as never),
      () => controller.update(auth, BUDGET_ID, body as never),
    ]) {
      const err = await errorOf(call);
      expect((err as { code?: string }).code).toBe('SIGNATURE_REQUIRED');
    }
    expect(query).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });
});
