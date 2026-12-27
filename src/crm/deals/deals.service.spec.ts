import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../common/http/api-error.js';
import type { AppConfig } from '../../config/config.js';
import type { DealsRepository } from './deals.repository.js';
import { DealsService } from './deals.service.js';
import { DEAL_STAGES, type DealResponse } from './deals.types.js';

const TENANT = 'aaaaaaaa-0000-4000-8000-000000000001';
const CLIENT = 'cccccccc-0000-4000-8000-000000000001';
const BRANCH_NORTE = 'bbbbbbbb-0000-4000-8000-00000000000a';
const BRANCH_SUR = 'bbbbbbbb-0000-4000-8000-00000000000b';
const DEAL = 'dddddddd-0000-4000-8000-000000000001';

function deal(overrides: Partial<DealResponse> = {}): DealResponse {
  return {
    id: DEAL,
    clientId: CLIENT,
    client: { id: CLIENT, name: 'Constructora Andina' },
    branchId: BRANCH_NORTE,
    branch: { id: BRANCH_NORTE, name: 'Norte', code: 'SUC-NORTE' },
    title: 'Bodega Parque Industrial',
    projectId: null,
    stage: 'prospecting',
    currency: 'COP',
    estimatedValue: 0,
    expectedCloseDate: null,
    assignedUserId: null,
    lostReason: null,
    notes: null,
    visitDate: null,
    visitPhotosCount: 0,
    coverSurveyPhotoId: null,
    proposalStatus: null,
    createdAt: '2026-12-10T09:22:31.123456Z',
    updatedAt: '2026-12-10T09:22:31.123456Z',
    ...overrides,
  };
}

function build(config: Partial<AppConfig> = { defaultCurrency: 'COP' }) {
  const repo = {
    findClientForTenant: vi.fn(),
    findBranchForTenant: vi.fn(),
    findMemberArea: vi.fn(),
    listDeals: vi.fn(),
    listAllDealsForKanban: vi.fn(),
    findDealById: vi.fn(),
    createDeal: vi.fn(),
    updateDeal: vi.fn(),
    moveDealStage: vi.fn(),
  };
  const service = new DealsService(
    repo as unknown as DealsRepository,
    config as AppConfig,
  );
  return { repo, service };
}

/** Comprueba que la promesa rechaza con ApiError de ese código y mensaje. */
async function expectApiError(
  promise: Promise<unknown>,
  code: string,
  message: string,
): Promise<void> {
  const error = await promise.then(
    () => {
      throw new Error('se esperaba un rechazo');
    },
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(ApiError);
  expect((error as ApiError).code).toBe(code);
  expect((error as ApiError).message).toBe(message);
}

describe('DealsService.createDeal', () => {
  let ctx: ReturnType<typeof build>;

  beforeEach(() => {
    ctx = build();
    ctx.repo.findClientForTenant.mockResolvedValue({
      id: CLIENT,
      branchId: BRANCH_NORTE,
    });
    ctx.repo.findBranchForTenant.mockResolvedValue({
      id: BRANCH_NORTE,
      status: 'active',
    });
    ctx.repo.createDeal.mockResolvedValue(DEAL);
    ctx.repo.findDealById.mockResolvedValue(deal());
  });

  it('sin branchId hereda la sucursal del cliente y queda en prospecting por defecto', async () => {
    const out = await ctx.service.createDeal(TENANT, {
      clientId: CLIENT,
      title: 'Bodega Parque Industrial',
    });

    expect(ctx.repo.findClientForTenant).toHaveBeenCalledWith(CLIENT, TENANT);
    expect(ctx.repo.findBranchForTenant).toHaveBeenCalledWith(
      BRANCH_NORTE,
      TENANT,
    );
    expect(ctx.repo.createDeal).toHaveBeenCalledWith(
      TENANT,
      { clientId: CLIENT, title: 'Bodega Parque Industrial' },
      {
        branchId: BRANCH_NORTE,
        stage: 'prospecting',
        currency: 'COP',
        estimatedValue: 0,
        lostReason: null,
      },
    );
    expect(out.id).toBe(DEAL);
  });

  it('con branchId explícito usa esa sucursal y no la del cliente', async () => {
    ctx.repo.findBranchForTenant.mockResolvedValue({
      id: BRANCH_SUR,
      status: 'active',
    });
    await ctx.service.createDeal(TENANT, {
      clientId: CLIENT,
      branchId: BRANCH_SUR,
      title: 'Obra Sur',
    });
    expect(ctx.repo.findBranchForTenant).toHaveBeenCalledWith(
      BRANCH_SUR,
      TENANT,
    );
    expect(ctx.repo.createDeal.mock.calls[0][2]).toMatchObject({
      branchId: BRANCH_SUR,
    });
  });

  it('cliente inexistente o de otro tenant -> 404 NOT_FOUND y no inserta', async () => {
    ctx.repo.findClientForTenant.mockResolvedValue(null);
    await expectApiError(
      ctx.service.createDeal(TENANT, { clientId: CLIENT, title: 'Obra' }),
      'NOT_FOUND',
      'El cliente no existe',
    );
    expect(ctx.repo.createDeal).not.toHaveBeenCalled();
  });

  it('sucursal inexistente o de otro tenant -> 400 VALIDATION_ERROR', async () => {
    ctx.repo.findBranchForTenant.mockResolvedValue(null);
    await expectApiError(
      ctx.service.createDeal(TENANT, {
        clientId: CLIENT,
        branchId: BRANCH_SUR,
        title: 'Obra',
      }),
      'VALIDATION_ERROR',
      'La sucursal no existe',
    );
    expect(ctx.repo.createDeal).not.toHaveBeenCalled();
  });

  it('sucursal heredada inactiva -> 400 BRANCH_INACTIVE (la herencia también exige activa)', async () => {
    ctx.repo.findBranchForTenant.mockResolvedValue({
      id: BRANCH_NORTE,
      status: 'inactive',
    });
    await expectApiError(
      ctx.service.createDeal(TENANT, { clientId: CLIENT, title: 'Obra' }),
      'BRANCH_INACTIVE',
      'La sucursal está inactiva',
    );
    expect(ctx.repo.createDeal).not.toHaveBeenCalled();
  });

  it('etapa lost sin motivo -> 400 VALIDATION_ERROR; con motivo lo guarda', async () => {
    await expectApiError(
      ctx.service.createDeal(TENANT, {
        clientId: CLIENT,
        title: 'Obra',
        stage: 'lost',
      }),
      'VALIDATION_ERROR',
      'El motivo de pérdida es obligatorio para la etapa lost',
    );
    expect(ctx.repo.createDeal).not.toHaveBeenCalled();

    await ctx.service.createDeal(TENANT, {
      clientId: CLIENT,
      title: 'Obra',
      stage: 'lost',
      lostReason: 'Presupuesto fuera de alcance',
    });
    expect(ctx.repo.createDeal.mock.calls[0][2]).toMatchObject({
      stage: 'lost',
      lostReason: 'Presupuesto fuera de alcance',
    });
  });

  it('motivo de pérdida solo se guarda en etapa lost', async () => {
    await ctx.service.createDeal(TENANT, {
      clientId: CLIENT,
      title: 'Obra',
      stage: 'negotiation',
      lostReason: 'Motivo que no aplica',
    });
    expect(ctx.repo.createDeal.mock.calls[0][2]).toMatchObject({
      lostReason: null,
    });
  });

  it('moneda: la explícita gana; si no, DEFAULT_CURRENCY de la configuración; vacía -> COP', async () => {
    await ctx.service.createDeal(TENANT, {
      clientId: CLIENT,
      title: 'Obra',
      currency: 'MXN',
    });
    expect(ctx.repo.createDeal.mock.calls[0][2]).toMatchObject({
      currency: 'MXN',
    });

    const eur = build({ defaultCurrency: 'EUR' });
    eur.repo.findClientForTenant.mockResolvedValue({
      id: CLIENT,
      branchId: BRANCH_NORTE,
    });
    eur.repo.findBranchForTenant.mockResolvedValue({
      id: BRANCH_NORTE,
      status: 'active',
    });
    eur.repo.createDeal.mockResolvedValue(DEAL);
    eur.repo.findDealById.mockResolvedValue(deal());
    await eur.service.createDeal(TENANT, { clientId: CLIENT, title: 'Obra' });
    expect(eur.repo.createDeal.mock.calls[0][2]).toMatchObject({
      currency: 'EUR',
    });

    const empty = build({ defaultCurrency: '' });
    empty.repo.findClientForTenant.mockResolvedValue({
      id: CLIENT,
      branchId: BRANCH_NORTE,
    });
    empty.repo.findBranchForTenant.mockResolvedValue({
      id: BRANCH_NORTE,
      status: 'active',
    });
    empty.repo.createDeal.mockResolvedValue(DEAL);
    empty.repo.findDealById.mockResolvedValue(deal());
    await empty.service.createDeal(TENANT, { clientId: CLIENT, title: 'Obra' });
    expect(empty.repo.createDeal.mock.calls[0][2]).toMatchObject({
      currency: 'COP',
    });
  });
});

describe('DealsService.updateDeal', () => {
  let ctx: ReturnType<typeof build>;

  beforeEach(() => {
    ctx = build();
    ctx.repo.findDealById.mockResolvedValue(deal());
    ctx.repo.updateDeal.mockResolvedValue(undefined);
  });

  it('trato de otro tenant o inexistente -> 404 NOT_FOUND', async () => {
    ctx.repo.findDealById.mockResolvedValue(null);
    await expectApiError(
      ctx.service.updateDeal(TENANT, DEAL, { title: 'Nuevo' }),
      'NOT_FOUND',
      'El trato no existe',
    );
    expect(ctx.repo.findDealById).toHaveBeenCalledWith(DEAL, TENANT);
    expect(ctx.repo.updateDeal).not.toHaveBeenCalled();
  });

  it('responsable de área mano_de_obra o sin área -> 400', async () => {
    const USER = 'uuuuuuuu-0000-4000-8000-000000000001';
    for (const area of ['mano_de_obra', null]) {
      ctx.repo.findMemberArea.mockResolvedValue(area);
      await expectApiError(
        ctx.service.updateDeal(TENANT, DEAL, { assignedUserId: USER }),
        'VALIDATION_ERROR',
        'El responsable debe pertenecer al área de ventas o administrativa',
      );
    }
    expect(ctx.repo.updateDeal).not.toHaveBeenCalled();
  });

  it('responsable de ventas se acepta; no miembro -> 404; null limpia sin validar', async () => {
    const USER = 'uuuuuuuu-0000-4000-8000-000000000001';
    ctx.repo.findMemberArea.mockResolvedValue('ventas');
    await ctx.service.updateDeal(TENANT, DEAL, { assignedUserId: USER });
    expect(ctx.repo.updateDeal).toHaveBeenCalledTimes(1);

    ctx.repo.findMemberArea.mockResolvedValue(undefined);
    await expectApiError(
      ctx.service.updateDeal(TENANT, DEAL, { assignedUserId: USER }),
      'NOT_FOUND',
      'El responsable no es miembro de la empresa',
    );

    ctx.repo.findMemberArea.mockClear();
    await ctx.service.updateDeal(TENANT, DEAL, { assignedUserId: null });
    expect(ctx.repo.findMemberArea).not.toHaveBeenCalled();
  });

  it('pasar a lost sin motivo ni motivo guardado -> 400', async () => {
    await expectApiError(
      ctx.service.updateDeal(TENANT, DEAL, { stage: 'lost' }),
      'VALIDATION_ERROR',
      'El motivo de pérdida es obligatorio para la etapa lost',
    );
    expect(ctx.repo.updateDeal).not.toHaveBeenCalled();
  });

  it('pasar a lost sin motivo en el PATCH pero con motivo ya guardado -> se permite', async () => {
    ctx.repo.findDealById.mockResolvedValue(
      deal({ lostReason: 'Motivo previo guardado' }),
    );
    await ctx.service.updateDeal(TENANT, DEAL, { stage: 'lost' });
    expect(ctx.repo.updateDeal).toHaveBeenCalledWith(DEAL, TENANT, {
      stage: 'lost',
    });
  });

  it('cliente inexistente -> 404; sucursal inactiva -> BRANCH_INACTIVE', async () => {
    ctx.repo.findClientForTenant.mockResolvedValue(null);
    await expectApiError(
      ctx.service.updateDeal(TENANT, DEAL, { clientId: CLIENT }),
      'NOT_FOUND',
      'El cliente no existe',
    );

    ctx.repo.findBranchForTenant.mockResolvedValue({
      id: BRANCH_SUR,
      status: 'inactive',
    });
    await expectApiError(
      ctx.service.updateDeal(TENANT, DEAL, { branchId: BRANCH_SUR }),
      'BRANCH_INACTIVE',
      'La sucursal está inactiva',
    );
  });

  it('pasa al repositorio solo los campos enviados (null se conserva para NULL)', async () => {
    await ctx.service.updateDeal(TENANT, DEAL, {
      title: 'Nuevo título',
      expectedCloseDate: null,
    });
    expect(ctx.repo.updateDeal).toHaveBeenCalledWith(DEAL, TENANT, {
      title: 'Nuevo título',
      expectedCloseDate: null,
    });
  });
});

describe('DealsService.moveStage', () => {
  let ctx: ReturnType<typeof build>;

  beforeEach(() => {
    ctx = build();
    ctx.repo.findDealById.mockResolvedValue(deal({ stage: 'negotiation' }));
    ctx.repo.moveDealStage.mockResolvedValue(undefined);
  });

  it('trato inexistente se comprueba antes que el motivo (404 gana a 400)', async () => {
    ctx.repo.findDealById.mockResolvedValue(null);
    await expectApiError(
      ctx.service.moveStage(TENANT, DEAL, 'lost'),
      'NOT_FOUND',
      'El trato no existe',
    );
  });

  it('lost sin motivo -> 400 y no mueve', async () => {
    await expectApiError(
      ctx.service.moveStage(TENANT, DEAL, 'lost'),
      'VALIDATION_ERROR',
      'El motivo de pérdida es obligatorio para la etapa lost',
    );
    expect(ctx.repo.moveDealStage).not.toHaveBeenCalled();
  });

  it('lost con motivo registra el motivo', async () => {
    await ctx.service.moveStage(
      TENANT,
      DEAL,
      'lost',
      'Presupuesto fuera de alcance',
    );
    expect(ctx.repo.moveDealStage).toHaveBeenCalledWith(
      DEAL,
      TENANT,
      'lost',
      'Presupuesto fuera de alcance',
    );
  });

  it('salir de lost limpia el motivo (lost_reason = NULL)', async () => {
    await ctx.service.moveStage(TENANT, DEAL, 'won', 'Motivo que no aplica');
    expect(ctx.repo.moveDealStage).toHaveBeenCalledWith(
      DEAL,
      TENANT,
      'won',
      null,
    );
  });
});

describe('DealsService.kanban', () => {
  it('siempre devuelve las 7 etapas en orden, con conteo y suma; ignora etapas desconocidas', async () => {
    const { repo, service } = build();
    repo.listAllDealsForKanban.mockResolvedValue([
      deal({ id: 'd1', stage: 'prospecting', estimatedValue: 30000000 }),
      deal({ id: 'd2', stage: 'prospecting', estimatedValue: 20000000 }),
      deal({ id: 'd3', stage: 'site_visit', estimatedValue: 120000000 }),
      deal({ id: 'd4', stage: 'etapa-inventada', estimatedValue: 999 }),
    ]);

    const out = await service.kanban(TENANT);

    expect(out.stages.map((s) => s.key)).toEqual([...DEAL_STAGES]);
    const prospecting = out.stages[0];
    expect(prospecting).toMatchObject({
      name: 'Prospección',
      count: 2,
      totalEstimatedValue: 50000000,
    });
    expect(prospecting.deals.map((d) => d.id)).toEqual(['d1', 'd2']);
    expect(out.stages[1]).toMatchObject({
      key: 'site_visit',
      count: 1,
      totalEstimatedValue: 120000000,
    });
    expect(out.stages[6]).toEqual({
      key: 'lost',
      name: 'Perdida / Descartada',
      count: 0,
      totalEstimatedValue: 0,
      deals: [],
    });
  });

  it('filtra por sucursal solo cuando se pasa branchId', async () => {
    const { repo, service } = build();
    repo.listAllDealsForKanban.mockResolvedValue([]);

    await service.kanban(TENANT, BRANCH_NORTE);
    expect(repo.listAllDealsForKanban).toHaveBeenLastCalledWith(
      TENANT,
      BRANCH_NORTE,
    );

    await service.kanban(TENANT);
    expect(repo.listAllDealsForKanban).toHaveBeenLastCalledWith(
      TENANT,
      undefined,
    );
  });
});

describe('DealsService.listDeals', () => {
  it('pasa el tenant y la consulta tal cual al repositorio', async () => {
    const { repo, service } = build();
    const result = {
      data: [],
      meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
    };
    repo.listDeals.mockResolvedValue(result);
    const query = {
      search: '',
      sort: 'createdAt',
      order: 'desc',
      page: 1,
      limit: 20,
    } as const;

    await expect(service.listDeals(TENANT, query)).resolves.toBe(result);
    expect(repo.listDeals).toHaveBeenCalledWith(TENANT, query);
  });
});
