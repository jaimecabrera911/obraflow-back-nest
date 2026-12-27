import { describe, expect, it, vi } from 'vitest';
import { ProjectStatusRepository } from './status.repository.js';
import { ProjectStatusService } from './status.service.js';

function setup(status: string, options: { pending?: boolean; paid?: number } = {}) {
  const sqls: string[] = [];
  const query = vi.fn(async (sql: string) => {
    sqls.push(sql);
    if (sql.includes('AS pending')) return { rows: [{ pending: options.pending ?? false }] };
    if (sql.startsWith('SELECT status')) return { rows: [{ status, budget_id: null }] };
    return { rows: [] };
  });
  const db = { query, transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn({ query })) };
  const payments = {
    findBudget: vi.fn(),
    listPayments: vi.fn().mockResolvedValue([]),
    approvedChangeOrderTotals: vi.fn().mockResolvedValue(new Map([['p1', options.paid ?? 0]])),
  };
  const service = new ProjectStatusService(new ProjectStatusRepository(db as never), payments as never);
  return { service, sqls };
}
const change = (service: ProjectStatusService, to: never) => service.change('t1', 'p1', to, 'Acta', 'u1');
const wrote = (sqls: string[]) => sqls.some((sql) => sql.includes('INSERT INTO project_status_history'));

describe('Cambio de estado de obra', () => {
  it('guarda la transición con su historial', async () => {
    const { service, sqls } = setup('planning');
    await change(service, 'active' as never);
    expect(wrote(sqls)).toBe(true);
  });

  it.each([
    ['study', 'active', {}, 'INVALID_TRANSITION'],
    ['review', 'completed', {}, 'CLOSEOUT_REQUIRED'],
    ['completed', 'liquidated', { pending: true }, 'LIQUIDATION_PENDING'],
    ['completed', 'liquidated', { paid: 100 }, 'LIQUIDATION_PENDING'],
  ])('%s -> %s %o responde %s', async (from, to, options, code) => {
    const { service, sqls } = setup(from, options);
    await expect(change(service, to as never)).rejects.toMatchObject({ status: 409, code });
    expect(wrote(sqls)).toBe(false);
  });

  it('liquida sin pendientes ni saldo', async () => {
    const { service, sqls } = setup('completed');
    await change(service, 'liquidated' as never);
    expect(wrote(sqls)).toBe(true);
  });
});

describe('PATCH de la obra', () => {
  it('repetir el estado actual se ignora; cambiarlo es 409', async () => {
    const { ProjectsService } = await import('./projects.service.js');
    const repo = { updateProject: vi.fn().mockResolvedValue({ id: 'p1', status: 'active' }) };
    const service = new ProjectsService(repo as never, {} as never);
    vi.spyOn(service, 'getProject').mockResolvedValue({ id: 'p1', status: 'active' } as never);
    await expect(service.updateProject('t1', 'p1', { status: 'paused' })).rejects.toMatchObject({
      code: 'STATUS_CHANGE_NOT_ALLOWED',
    });
    await service.updateProject('t1', 'p1', { status: 'active', name: 'Nueva' });
    expect(repo.updateProject).toHaveBeenCalledWith('t1', 'p1', { name: 'Nueva' });
  });
});
