import { describe, expect, it, vi } from 'vitest';
import type { ApiError } from '../common/http/api-error.js';
import type { DatabaseService } from '../database/database.service.js';
import { ProjectsRepository } from './projects.repository.js';
import { ProjectsService } from './projects.service.js';
import {
  ConvertDealBody,
  CreateDirectProjectBody,
} from './projects.validation.js';

type Rows = Record<string, unknown>[];

/**
 * DatabaseService falso: `route` decide las filas según el SQL y los parámetros.
 * Las transacciones ejecutan la función con el mismo `query`, como la transacción real.
 */
function fakeDb(route: (sql: string, params: unknown[]) => Rows) {
  const query = vi.fn(async (sql: string, params?: unknown[]) => ({
    rows: route(sql, params ?? []),
    rowCount: 0,
  }));
  const tx = { query };
  const transaction = vi.fn(async (fn: (t: typeof tx) => Promise<unknown>) =>
    fn(tx),
  );
  return {
    db: { query, transaction } as unknown as DatabaseService,
    query,
  };
}

function serviceWith(route: (sql: string, params: unknown[]) => Rows) {
  const { db, query } = fakeDb(route);
  return { service: new ProjectsService(new ProjectsRepository(db), { notifyUsers: vi.fn() } as never), query };
}

async function captureError(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (err) {
    return err as ApiError;
  }
  throw new Error('expected the promise to reject');
}

const dealRow = (overrides: Rows[number] = {}) => ({
  id: 'd1',
  branch_id: 'b1',
  client_id: 'c1',
  title: 'Edificio',
  project_id: null,
  ...overrides,
});

const validConvertBody = (
  overrides: Partial<ConvertDealBody> = {},
): ConvertDealBody => ({
  projectCode: 'OBRA-2026-001',
  projectName: null,
  startDate: null,
  estimatedEndDate: null,
  ...overrides,
});

describe('ProjectsService (portado de internal/projects/projects_test.go)', () => {
  it('rejects already converted deal with 409 DEAL_ALREADY_CONVERTED', async () => {
    const { service } = serviceWith((sql) =>
      sql.includes('FROM crm_deals')
        ? [dealRow({ project_id: 'p-existing' })]
        : [],
    );

    const err = await captureError(
      service.convertDealToProject(
        't1',
        'd1',
        validConvertBody({ projectCode: 'OBRA-1' }),
      ),
    );

    expect(err.getStatus()).toBe(409);
    expect(err.code).toBe('DEAL_ALREADY_CONVERTED');
  });

  it('rejects deal without approved quote with 400 NO_APPROVED_QUOTE', async () => {
    const { service } = serviceWith((sql) =>
      sql.includes('FROM crm_deals') ? [dealRow()] : [],
    );

    const err = await captureError(
      service.convertDealToProject(
        't1',
        'd1',
        validConvertBody({ projectCode: 'OBRA-1' }),
      ),
    );

    expect(err.getStatus()).toBe(400);
    expect(err.code).toBe('NO_APPROVED_QUOTE');
  });

  it('converts deal with approved quote into project and marks deal won', async () => {
    const { service, query } = serviceWith((sql, params) => {
      if (sql.includes('FROM crm_deals') && sql.includes('SELECT'))
        return [dealRow()];
      if (sql.includes('FROM crm_quotes'))
        return [{ id: 'q1', currency: 'USD', total: 1463700 }];
      if (sql.includes('FROM crm_quote_items'))
        return [
          {
            id: 'qi1',
            position: 1,
            category: '01',
            description: 'Desc',
            unit: 'ml',
            quantity: 100,
            unit_price: 500,
            total_price: 500,
          },
        ];
      if (sql.includes('INSERT INTO projects'))
        return [
          {
            id: 'p1',
            branch_id: params[1],
            client_id: params[2],
            deal_id: params[3],
            budget_id: null,
            code: params[4],
            name: params[5],
            address: '',
            client_name: '',
            status: params[6],
            currency: params[7],
            initial_budget: params[8],
            start_date: null,
            estimated_end_date: null,
            created_at: '2026-12-10 09:22:31.123456+00',
          },
        ];
      if (sql.includes('INSERT INTO project_budget_items'))
        return [
          {
            id: 'bi-qi1',
            position: params[2],
            category: params[3],
            description: params[4],
            unit: params[5],
            quantity: params[6],
            unit_price: params[7],
            total_price: params[8],
          },
        ];
      return [];
    });

    const res = await service.convertDealToProject(
      't1',
      'd1',
      validConvertBody({ projectCode: 'OBRA-2026-001' }),
    );

    expect(res.deal).toEqual({ id: 'd1', stage: 'won', projectId: 'p1' });
    expect(res.project.budgetItemsCount).toBe(1);
    expect(res.project.name).toBe('Edificio');
    expect(res.project.status).toBe('approved');
    expect(res.project.currency).toBe('USD');
    expect(res.project.initialBudget).toBe(1463700);
    expect(res.project.branchId).toBe('b1');
    expect(res.project.clientId).toBe('c1');
    expect(res.project.createdAt).toBe('2026-12-10T09:22:31.123456Z');
    expect(res.project.dealId).toBe('d1');
    expect(res.project).not.toHaveProperty('budgetId');

    const updateCall = query.mock.calls.find(([sql]) =>
      sql.includes('UPDATE crm_deals'),
    );
    expect(updateCall?.[1]).toEqual(['p1', expect.any(Date), 'd1', 't1']);
  });

  it('returns 404 NOT_FOUND when the deal does not exist', async () => {
    const { service } = serviceWith(() => []);

    const err = await captureError(
      service.convertDealToProject('t1', 'd1', validConvertBody()),
    );

    expect(err.getStatus()).toBe(404);
    expect(err.code).toBe('NOT_FOUND');
    expect(err.message).toBe('El trato no existe');
  });
});

describe('ProjectsService: validaciones de conversión (handler Go)', () => {
  it('reports every invalid field in Go order with the Go messages', async () => {
    const { service, query } = serviceWith(() => []);

    const err = await captureError(
      service.convertDealToProject(
        't1',
        'd1',
        validConvertBody({
          projectCode: 'a b',
          projectName: 'x',
          startDate: '2027-01-15',
          estimatedEndDate: 'no-fecha',
        }),
      ),
    );

    expect(err.getStatus()).toBe(400);
    expect(err.code).toBe('VALIDATION_ERROR');
    expect(err.details).toEqual([
      {
        path: 'projectCode',
        message:
          'El código del proyecto debe tener entre 3 y 30 caracteres válidos',
      },
      {
        path: 'projectName',
        message: 'El nombre del proyecto debe tener entre 2 y 150 caracteres',
      },
      {
        path: 'startDate',
        message: 'La fecha de inicio debe ser ISO 8601 UTC',
      },
      {
        path: 'estimatedEndDate',
        message: 'La fecha de término debe ser ISO 8601 UTC',
      },
    ]);
    expect(query).not.toHaveBeenCalled();
  });

  it('rejects an end date that is not after the start date, without touching the database', async () => {
    const { service, query } = serviceWith(() => []);

    const err = await captureError(
      service.convertDealToProject(
        't1',
        'd1',
        validConvertBody({
          startDate: '2027-01-15T00:00:00.000Z',
          estimatedEndDate: '2027-01-15T00:00:00Z',
        }),
      ),
    );

    expect(err.details).toEqual([
      {
        path: 'estimatedEndDate',
        message: 'La fecha de término debe ser posterior a la de inicio',
      },
    ]);
    expect(query).not.toHaveBeenCalled();
  });
});

describe('ProjectsService.createDirectProject', () => {
  it('rejects a name shorter than 2 code points with the Go message', async () => {
    const { service, query } = serviceWith(() => []);
    const body = CreateDirectProjectBody.parse({ name: ' a ' });

    const err = await captureError(service.createDirectProject('t1', body));

    expect(err.getStatus()).toBe(400);
    expect(err.details).toEqual([
      {
        path: 'name',
        message: 'El nombre del proyecto debe tener entre 2 y 150 caracteres',
      },
    ]);
    expect(query).not.toHaveBeenCalled();
  });

   it('returns BUDGET_ALREADY_HAS_PROJECT when the budget uniqueness constraint rejects an insert', async () => {
     const query = vi.fn(async (sql: string) => {
       if (sql.includes('FROM budgets')) return { rows: [{ chapters: [], client_name: 'Cliente', status: 'approved' }] };
       if (sql.includes('tenant_project_sequences')) return { rows: [{ project_number: 1 }] };
       throw Object.assign(new Error('duplicate budget'), {
         code: '23505',
         constraint: 'projects_tenant_budget_unique',
       });
     });
     const db = {
       query,
       transaction: vi.fn(async (fn: (tx: { query: typeof query }) => Promise<unknown>) =>
         fn({ query }),
       ),
     } as unknown as DatabaseService;
     const service = new ProjectsService(new ProjectsRepository(db), { notifyUsers: vi.fn() } as never);
 
     const err = await captureError(
       service.createDirectProject('t1', CreateDirectProjectBody.parse({ name: 'Obra norte', budgetId: 'b1' })),
     );
 
     expect(err.getStatus()).toBe(409);
     expect(err.code).toBe('BUDGET_ALREADY_HAS_PROJECT');
     expect(query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO projects'), expect.arrayContaining(['t1', 'b1']));
   });
 
   it('generates a P0000001-style consecutive code from the tenant sequence', async () => {
    const { service, query } = serviceWith((sql, params) => {
      if (sql.includes('FROM budgets')) return [{ chapters: [], client_name: 'C', status: 'approved' }];
      if (sql.includes('tenant_project_sequences'))
        return [{ project_number: Number(params[0] === 't1' ? 1 : 1) }];
      if (sql.includes('INSERT INTO projects'))
        return [
          {
            id: 'p1',
            branch_id: '',
            client_id: '',
            deal_id: null,
            budget_id: null,
            code: params[5],
            name: params[6],
            address: params[7],
            client_name: params[8],
            status: params[16],
            currency: params[17],
            initial_budget: params[18],
            start_date: null,
            estimated_end_date: null,
            created_at: '2026-12-10 09:22:31+00',
          },
        ];
      return [];
    });

    const project = await service.createDirectProject(
      't1',
      CreateDirectProjectBody.parse({ name: 'Obra norte', budgetId: 'b1' }),
    );

    expect(project.code).toBe('P0000001');
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('tenant_project_sequences'),
      ['t1'],
    );
  });

  it('applies the Go defaults (custom code, status approved, currency COP) and maps 23505 to 409', async () => {
    const uniqueViolation = Object.assign(new Error('dup'), { code: '23505' });
     const query = vi.fn(async (sql: string, _params?: unknown[]) => {
       if (sql.includes('FROM budgets')) return { rows: [{ chapters: [], client_name: 'C', status: 'approved' }] };
       if (sql.includes('tenant_project_sequences')) return { rows: [{ project_number: 1 }] };
       throw uniqueViolation;
     });
    const db = {
      query,
      transaction: vi.fn(
        async (fn: (tx: { query: typeof query }) => Promise<unknown>) =>
          fn({ query }),
      ),
    } as unknown as DatabaseService;
    const service = new ProjectsService(new ProjectsRepository(db), { notifyUsers: vi.fn() } as never);
    const body = CreateDirectProjectBody.parse({
      name: 'Obra norte',
      code: ' ab-1 ',
      budgetId: 'b1',
    });

    const err = await captureError(service.createDirectProject('t1', body));

    expect(err.getStatus()).toBe(409);
    expect(err.code).toBe('PROJECT_CODE_ALREADY_EXISTS');
    const params = query.mock.calls.find(([sql]) => sql.includes('INSERT INTO projects'))?.[1] as unknown[];
    // Con código propio no se consume el consecutivo.
    expect(query.mock.calls.some(([sql]) => sql.includes('tenant_project_sequences'))).toBe(false);
    expect(params[5]).toBe('AB-1');
    expect(params[16]).toBe('approved');
    expect(params[17]).toBe('COP');
  });

  it.each([undefined, '', '   '])('sin presupuesto (%j) no crea la obra', async (budgetId) => {
    const { service, query } = serviceWith(() => []);
    const err = await captureError(service.createDirectProject('t1', CreateDirectProjectBody.parse({ name: 'Obra norte', budgetId })));
    expect([err.getStatus(), err.code]).toEqual([400, 'VALIDATION_ERROR']);
    expect(err.details).toEqual([expect.objectContaining({ path: 'budgetId' })]);
    expect(query).not.toHaveBeenCalled();
  });
});

describe('ProjectsService: presupuesto aprobado (RN-004)', () => {
  const create = (rows: Rows) => {
    const { service, query } = serviceWith((sql) => (sql.includes('FROM budgets') ? rows : []));
    const body = CreateDirectProjectBody.parse({ name: 'Obra norte', code: 'X-1', budgetId: 'b1' });
    return { result: service.createDirectProject('t1', body), query };
  };
  const inserted = (query: ReturnType<typeof serviceWith>['query']) =>
    query.mock.calls.some(([sql]) => sql.includes('INSERT INTO projects'));

  it.each(['draft', 'sent'])('no crea obra desde un presupuesto %s', async (status) => {
    const { result, query } = create([{ chapters: [], client_name: 'C', status }]);
    const err = await captureError(result);
    expect([err.getStatus(), err.code]).toEqual([409, 'BUDGET_NOT_APPROVED']);
    expect(inserted(query)).toBe(false);
  });

  it('presupuesto inexistente o de otra empresa -> 404', async () => {
    const { result, query } = create([]);
    expect((await captureError(result)).getStatus()).toBe(404);
    expect(inserted(query)).toBe(false);
  });

  const current = {
    id: 'p1', branch_id: '', client_id: '', deal_id: null, budget_id: 'b1', code: 'X', name: 'Obra',
    address: '', client_name: '', status: 'active', currency: 'COP', initial_budget: 1000,
    start_date: null, estimated_end_date: null, created_at: '2026-12-10 09:22:31+00',
  };
  const patching = (approved: boolean) =>
    serviceWith((sql) => {
      if (sql.includes('JOIN budgets')) return approved ? [{}] : [];
      if (sql.includes('project_budget_items')) return [];
      return [current];
    }).service;

  it('no cambia el valor base de una obra con presupuesto aprobado', async () => {
    const err = await captureError(patching(true).updateProject('t1', 'p1', { initialBudget: 2000 }));
    expect([err.getStatus(), err.code]).toEqual([409, 'BUDGET_LOCKED']);
  });

  it('admite reenviar el mismo valor, y cambiarlo sin presupuesto aprobado', async () => {
    await expect(patching(true).updateProject('t1', 'p1', { initialBudget: 1000 })).resolves.toBeDefined();
    await expect(patching(false).updateProject('t1', 'p1', { initialBudget: 2000 })).resolves.toBeDefined();
  });
});
