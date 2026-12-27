import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DatabaseService } from '../../database/database.service.js';
import { DealsRepository } from './deals.repository.js';

const TENANT = 'aaaaaaaa-0000-4000-8000-000000000001';
const BRANCH = 'bbbbbbbb-0000-4000-8000-00000000000a';
const DEAL = 'dddddddd-0000-4000-8000-000000000001';

/** Fila tal como la devuelve pg con los parsers del core (timestamps y date como texto crudo). */
const ROW = {
  id: DEAL,
  client_id: 'cccccccc-0000-4000-8000-000000000001',
  client_ref_id: 'cccccccc-0000-4000-8000-000000000001',
  client_name: 'Constructora Andina',
  branch_id: BRANCH,
  branch_ref_id: BRANCH,
  branch_name: 'Norte',
  branch_code: 'SUC-NORTE',
  title: 'Bodega',
  project_id: null,
  stage: 'won',
  currency: 'COP',
  estimated_value: 15000000,
  expected_close_date: '2026-12-31 00:00:00+00',
  assigned_user_id: null,
  lost_reason: null,
  notes: null,
  visit_date: '2026-11-25',
  visit_photos_count: 2,
  cover_survey_photo_id: 'eeeeeeee-0000-4000-8000-000000000001',
  created_at: '2026-12-10 09:22:31.123456+00',
  updated_at: '2026-12-10 09:22:31.123456+00',
};

function build() {
  const query = vi.fn();
  const txQuery = vi.fn();
  const db = {
    query,
    txQuery,
    transaction: vi.fn(async (fn: (tx: { query: typeof txQuery }) => Promise<unknown>) => fn({ query: txQuery })),
  };
  const repo = new DealsRepository(db as unknown as DatabaseService);
  return { db, repo };
}

describe('DealsRepository', () => {
  let ctx: ReturnType<typeof build>;

  beforeEach(() => {
    ctx = build();
  });

  it('listDeals: filtros en orden, búsqueda con LIKE escapado, LIMIT/OFFSET al final y meta', async () => {
    ctx.db.query
      .mockResolvedValueOnce({ rows: [{ total: 25 }] })
      .mockResolvedValueOnce({ rows: [ROW] });

    const out = await ctx.repo.listDeals(TENANT, {
      branchId: BRANCH,
      stage: 'won',
      search: 'a_%b',
      sort: 'estimatedValue',
      order: 'asc',
      page: 2,
      limit: 10,
      clientId: undefined,
      assignedUserId: undefined,
    });

    const [countSql, countParams] = ctx.db.query.mock.calls[0];
    expect(countSql).toContain(
      'FROM crm_deals d WHERE d.tenant_id = $1 AND d.branch_id = $2 AND d.stage = $3 AND d.title ILIKE $4',
    );
    expect(countParams).toEqual([TENANT, BRANCH, 'won', '%a\\_\\%b%']);

    const [dataSql, dataParams] = ctx.db.query.mock.calls[1];
    expect(dataSql).toContain('ORDER BY d.estimated_value ASC');
    expect(dataSql).toContain('LIMIT $5 OFFSET $6');
    expect(dataParams).toEqual([TENANT, BRANCH, 'won', '%a\\_\\%b%', 10, 10]);

    expect(out.meta).toEqual({ page: 2, limit: 10, total: 25, totalPages: 3 });
    expect(out.data[0]).toMatchObject({
      id: DEAL,
      client: { id: ROW.client_ref_id, name: 'Constructora Andina' },
      branch: { id: BRANCH, name: 'Norte', code: 'SUC-NORTE' },
      estimatedValue: 15000000,
      expectedCloseDate: '2026-12-31T00:00:00Z',
      createdAt: '2026-12-10T09:22:31.123456Z',
      visitDate: '2026-11-25',
      visitPhotosCount: 2,
    });
  });

  it('listDeals sin filtros: orden por defecto, data vacía como [] y totalPages 0', async () => {
    ctx.db.query
      .mockResolvedValueOnce({ rows: [{ total: 0 }] })
      .mockResolvedValueOnce({ rows: [] });

    const out = await ctx.repo.listDeals(TENANT, {
      search: '',
      sort: 'createdAt',
      order: 'desc',
      page: 1,
      limit: 20,
    });

    expect(ctx.db.query.mock.calls[0][1]).toEqual([TENANT]);
    const [dataSql, dataParams] = ctx.db.query.mock.calls[1];
    expect(dataSql).toContain('ORDER BY d.created_at DESC');
    expect(dataSql).toContain('LIMIT $2 OFFSET $3');
    expect(dataParams).toEqual([TENANT, 20, 0]);
    expect(out).toEqual({
      data: [],
      meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
    });
  });

  it('listAllDealsForKanban: con sucursal filtra por branch_id; sin ella solo por tenant', async () => {
    ctx.db.query.mockResolvedValue({ rows: [ROW] });

    await ctx.repo.listAllDealsForKanban(TENANT, BRANCH);
    expect(ctx.db.query.mock.calls[0][0]).toContain(
      'WHERE d.tenant_id = $1 AND d.branch_id = $2 ORDER BY d.created_at DESC',
    );
    expect(ctx.db.query.mock.calls[0][1]).toEqual([TENANT, BRANCH]);

    await ctx.repo.listAllDealsForKanban(TENANT);
    expect(ctx.db.query.mock.calls[1][0]).toContain(
      'WHERE d.tenant_id = $1 ORDER BY d.created_at DESC',
    );
    expect(ctx.db.query.mock.calls[1][1]).toEqual([TENANT]);
  });

  it('findDealById: filtra por tenant y devuelve null si no existe (404 en el servicio)', async () => {
    ctx.db.query.mockResolvedValueOnce({ rows: [] });
    await expect(ctx.repo.findDealById(DEAL, TENANT)).resolves.toBeNull();
    expect(ctx.db.query.mock.calls[0][0]).toContain(
      'WHERE d.id = $1 AND d.tenant_id = $2',
    );
    expect(ctx.db.query.mock.calls[0][1]).toEqual([DEAL, TENANT]);
  });

  it('createDeal: INSERT con el orden de columnas de Go y devuelve el id', async () => {
    ctx.db.txQuery
      .mockResolvedValueOnce({ rows: [{ seq: 7 }] })
      .mockResolvedValueOnce({ rows: [{ id: DEAL }] });

    const id = await ctx.repo.createDeal(
      TENANT,
      { clientId: 'c1', title: 'Bodega', notes: 'Notas' },
      {
        branchId: BRANCH,
        stage: 'prospecting',
        currency: 'COP',
        estimatedValue: 0,
        lostReason: null,
      },
    );

    expect(id).toBe(DEAL);
    expect(ctx.db.txQuery.mock.calls[0][1]).toEqual([TENANT]);
    expect(ctx.db.txQuery.mock.calls[1][1]).toEqual([
      TENANT,
      'LEAD000007',
      'c1',
      BRANCH,
      null,
      'Bodega',
      'prospecting',
      'COP',
      0,
      null,
      null,
      'Notas',
    ]);
  });

  it('updateDeal: solo las columnas enviadas; null pone NULL', async () => {
    ctx.db.query.mockResolvedValueOnce({ rows: [] });

    await ctx.repo.updateDeal(DEAL, TENANT, {
      title: 'Nuevo',
      expectedCloseDate: null,
      notes: undefined,
    });

    const [sql, params] = ctx.db.query.mock.calls[0];
    expect(sql).toContain(
      'SET updated_at = $1, title = $2, expected_close_date = $3 WHERE id = $4 AND tenant_id = $5',
    );
    expect(params).toEqual([expect.any(Date), 'Nuevo', null, DEAL, TENANT]);
  });

  it('moveDealStage: UPDATE de etapa y motivo (null al salir de lost)', async () => {
    ctx.db.query.mockResolvedValueOnce({ rows: [] });

    await ctx.repo.moveDealStage(
      DEAL,
      TENANT,
      'lost',
      'Presupuesto fuera de alcance',
    );

    const [sql, params] = ctx.db.query.mock.calls[0];
    expect(sql).toContain('SET stage = $1, lost_reason = $2, updated_at = $3');
    expect(sql).toContain('WHERE id = $4 AND tenant_id = $5');
    expect(params).toEqual([
      'lost',
      'Presupuesto fuera de alcance',
      expect.any(Date),
      DEAL,
      TENANT,
    ]);
  });

  it('findClientForTenant y findBranchForTenant: mismo tenant en el WHERE', async () => {
    ctx.db.query
      .mockResolvedValueOnce({ rows: [{ id: 'c1', branch_id: BRANCH }] })
      .mockResolvedValueOnce({ rows: [] });

    await expect(ctx.repo.findClientForTenant('c1', TENANT)).resolves.toEqual({
      id: 'c1',
      branchId: BRANCH,
    });
    expect(ctx.db.query.mock.calls[0][1]).toEqual(['c1', TENANT]);

    await expect(
      ctx.repo.findBranchForTenant(BRANCH, TENANT),
    ).resolves.toBeNull();
    expect(ctx.db.query.mock.calls[1][0]).toContain(
      'FROM branches WHERE id = $1 AND tenant_id = $2',
    );
  });
});
