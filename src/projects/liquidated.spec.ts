import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
import { CostingController } from '../costing/costing.controller.js';
import { DailyLogsController } from '../dailylogs/dailylogs.controller.js';
import { LegacyProjectPaymentsController } from '../payments/payments-legacy.controller.js';
import { PaymentsController } from '../payments/payments.controller.js';
import { PortalService } from '../portal/portal.service.js';
import { TimeclockRepository } from '../timeclock/timeclock.repository.js';
import { TimeclockService } from '../timeclock/timeclock.service.js';
import { NotLiquidatedGuard } from './project-open.js';

const PROJECT = '11111111-1111-4111-8111-111111111111';
const CLOSED = { status: 409, code: 'PROJECT_CLOSED' };

const context = (params: Record<string, string>) =>
  ({
    switchToHttp: () => ({
      getRequest: () => ({ auth: { tenantId: 't1', hasPermission: () => true }, params }),
    }),
  }) as never;

const guardFor = (status: string) => new NotLiquidatedGuard({ query: vi.fn(async () => ({ rows: [{ status }] })) } as never);

describe('Obra liquidada: inmutable', () => {
  it('rechaza incluso a quien tiene todos los permisos; los demás estados pasan', async () => {
    await expect(guardFor('liquidated').canActivate(context({ id: PROJECT }))).rejects.toMatchObject(CLOSED);
    await expect(guardFor('liquidated').canActivate(context({ projectId: PROJECT }))).rejects.toMatchObject(CLOSED);
    await expect(guardFor('completed').canActivate(context({ id: PROJECT }))).resolves.toBe(true);
  });

  it.each([
    [CostingController, ['deleteExpense', 'quoteChangeOrder', 'createChangeOrder', 'approveChangeOrder', 'rejectChangeOrder']],
    [PaymentsController, ['create', 'update', 'void']],
    [LegacyProjectPaymentsController, ['add', 'remove']],
    [DailyLogsController, ['update', 'delete']],
  ] as const)('%o protege sus rutas de escritura', (controller, methods) => {
    const prototype = controller.prototype as unknown as Record<string, object>;
    const guarded = Object.getOwnPropertyNames(prototype).filter((name) =>
      ((Reflect.getMetadata('__guards__', prototype[name]) as unknown[] | undefined) ?? []).includes(NotLiquidatedGuard),
    );
    expect(guarded).toHaveLength(methods.length);
  });

  it('no deja marcar salida', async () => {
    const query = vi.fn(async () => ({ rows: [{ id: 'e1', clock_in_at: new Date(0), project_status: 'liquidated' }] }));
    const repo = new TimeclockRepository({ query } as never);
    await expect(repo.clockOut({ tenantId: 't1', userId: 'u1', at: new Date(), flags: [] })).resolves.toBe('liquidated');
    expect(query).toHaveBeenCalledTimes(1);
    const service = new TimeclockService({ clockOut: async () => 'liquidated' } as never, {} as never);
    await expect(service.clockOut({ tenantId: 't1', userId: 'u1' } as never, {})).rejects.toMatchObject(CLOSED);
  });

  it('no deja ajustar ni aprobar turnos', async () => {
    const repo = {
      findOne: async () => ({ project_id: PROJECT, clock_out_at: new Date() }),
      canWorkOn: async () => true,
      findProjectStatus: async () => 'liquidated',
      adjust: vi.fn(),
      approve: vi.fn(),
    };
    const service = new TimeclockService(repo as never, {} as never);
    const auth = { tenantId: 't1', userId: 'u1', hasPermission: () => true } as never;
    await expect(service.adjust(auth, 'e1', { breakMinutes: 0 })).rejects.toMatchObject(CLOSED);
    await expect(service.approve(auth, 'e1')).rejects.toMatchObject(CLOSED);
    expect(repo.adjust).not.toHaveBeenCalled();
    expect(repo.approve).not.toHaveBeenCalled();
  });

  it('el portal no firma ni rechaza órdenes de cambio', async () => {
    const repo = { signChangeOrder: vi.fn(), rejectChangeOrder: vi.fn() };
    const service = Object.create(PortalService.prototype) as PortalService;
    Object.assign(service, { repo, scope: async () => ({ link: { tenantId: 't1' }, project: { id: PROJECT, status: 'liquidated' } }) });
    await expect(service.signChangeOrder('t', 'c1', {} as never)).rejects.toMatchObject(CLOSED);
    await expect(service.rejectChangeOrder('t', 'c1', { name: 'Ana', comment: 'no' })).rejects.toMatchObject(CLOSED);
    expect(repo.signChangeOrder).not.toHaveBeenCalled();
    expect(repo.rejectChangeOrder).not.toHaveBeenCalled();
  });
});
