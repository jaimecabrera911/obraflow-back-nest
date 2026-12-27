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
    expect(query).toHaveBeenCalledTimes(2); // valida el trato y lo pasa a presupuesto
    expect(query.mock.calls[1][0]).toContain("stage = 'budgeting'");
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
      null, // deal_id (el trato no se encontró)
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

describe('budgets: obra del trato al aprobar', () => {
  const budget = {
    id: BUDGET_ID,
    dealId: DEAL_ID,
    clientName: 'Mariana',
    title: 'Obra',
    chapters: [{ name: 'Base', items: [{ quantity: 2, unitCostInternal: 50 }] }],
    status: 'approved',
  } as never;

  async function approve(existing: Record<string, unknown> | null, hasChapters = false) {
    const { db, query, txQuery } = fakeDb();
    query.mockResolvedValue(rows([{ exists: false }]));
    txQuery.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM crm_deals')) return rows([{ project_id: existing?.id ?? null, branch_id: 'br', client_id: 'cl' }]);
      if (sql.includes('FROM projects')) return rows(existing ? [existing] : []);
      if (sql.includes('tenant_project_sequences')) return rows([{ project_number: 1 }]);
      if (sql.includes('INSERT INTO projects')) return rows([{ id: 'nueva' }]);
      if (sql.includes('SELECT 1 FROM project_costing_chapters')) return rows(hasChapters ? [{}] : []);
      return rows([]);
    });
    await new BudgetsRepository(db).ensureProjectForApprovedBudget(TENANT, budget);
    const call = (part: string) => txQuery.mock.calls.find(([sql]) => String(sql).includes(part))?.[1] as unknown[] | undefined;
    return { call };
  }

  it.each([
    ['sin obra', null],
    ['con obra sin presupuesto', { id: 'vieja', budget_id: null, status: 'study' }],
    ['con obra de otro presupuesto', { id: 'vieja', budget_id: 'otro', status: 'active' }],
  ])('gana el trato %s', async (_case, existing) => {
    const { call } = await approve(existing);
    expect(call("stage = 'won'")).toEqual([DEAL_ID, TENANT]);
  });

  it('sin obra previa: la crea con el trato y le enlaza trato y diseños', async () => {
    const { call } = await approve(null);
    expect(call('INSERT INTO projects')?.at(-1)).toBe(DEAL_ID);
    expect(call('SET project_id')).toEqual(['nueva', DEAL_ID, TENANT]);
    expect(call('UPDATE design_projects')).toEqual(['nueva', TENANT, DEAL_ID]);
  });

  it('obra heredada en estudio sin presupuesto: se completa sin crear otra', async () => {
    const { call } = await approve({ id: 'vieja', budget_id: null, status: 'study' });
    expect(call('INSERT INTO projects')).toBeUndefined();
    expect(call('UPDATE projects')).toEqual(['vieja', TENANT, BUDGET_ID, DEAL_ID, 100, 'approved', 'cl', 'br']);
    expect(call('INSERT INTO project_status_history')).toEqual([TENANT, 'vieja', 'study', 'approved', expect.any(String), null]);
    expect(call('INSERT INTO project_costing_chapters')).toBeDefined();
    expect(call('UPDATE design_projects')).toEqual(['vieja', TENANT, DEAL_ID]);
  });

  it('obra heredada en otro estado y con capítulos: conserva ambos', async () => {
    const { call } = await approve({ id: 'vieja', budget_id: null, status: 'active' }, true);
    expect(call('UPDATE projects')?.[5]).toBe('active');
    expect(call('INSERT INTO project_status_history')).toBeUndefined();
    expect(call('INSERT INTO project_costing_chapters')).toBeUndefined();
  });

  it('la obra del trato ya tiene otro presupuesto: no hace nada', async () => {
    const { call } = await approve({ id: 'vieja', budget_id: 'otro', status: 'active' });
    for (const write of ['INSERT INTO projects', 'UPDATE projects', 'SET project_id', 'UPDATE design_projects']) {
      expect(call(write)).toBeUndefined();
    }
  });
});

describe('budgets: el trato pasa a presupuesto', () => {
  const run = async (action: 'create' | 'update', status: string, dealId: string | null) => {
    const budget = { id: BUDGET_ID, status, dealId };
    const repo = {
      dealExistsForTenant: vi.fn().mockResolvedValue(true),
      create: vi.fn().mockResolvedValue(budget),
      update: vi.fn().mockResolvedValue(budget),
      ensureProjectForApprovedBudget: vi.fn(),
      moveDealToBudgeting: vi.fn(),
    };
    const service = new BudgetsService(repo as unknown as BudgetsRepository);
    const input = { dealId, status: 'draft' } as never;
    await (action === 'create' ? service.create(TENANT, 'u1', input) : service.update(TENANT, BUDGET_ID, input));
    return repo;
  };

  it.each(['create', 'update'] as const)('%s sin aprobar avanza el trato', async (action) => {
    for (const status of ['draft', 'sent']) {
      const repo = await run(action, status, DEAL_ID);
      expect(repo.moveDealToBudgeting).toHaveBeenCalledWith(TENANT, DEAL_ID);
    }
  });

  it('aprobado o sin trato no pasa a presupuesto', async () => {
    expect((await run('create', 'approved', DEAL_ID)).moveDealToBudgeting).not.toHaveBeenCalled();
    expect((await run('update', 'draft', null)).moveDealToBudgeting).not.toHaveBeenCalled();
  });

  it('solo avanza desde prospección y visita', async () => {
    const { db, query } = fakeDb();
    query.mockResolvedValue(rows([]));
    await new BudgetsRepository(db).moveDealToBudgeting(TENANT, DEAL_ID);
    expect(query.mock.calls[0][1]).toEqual([DEAL_ID, TENANT, ['prospecting', 'site_visit']]);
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
