import { describe, expect, it, vi } from 'vitest';
import { CloseoutController, CloseoutBody } from './closeout.controller.js';
import { CloseoutRepository } from './closeout.repository.js';
import { CloseoutService } from './closeout.service.js';

const input = {
  deliveryNotes: 'ok',
  warrantyMonths: 12,
  signerName: 'Ana',
  signerIdNumber: '123',
  clientSignature: 'data:image/png;base64,AAAA',
  ip: '1',
  userAgent: 'x',
};

const READY = { progress_percent: 100, open_time_entries: 0, pending_change_orders: 0, pending_expenses: 0 };

function repoWith(state: { closed?: boolean; status?: string; readiness?: Partial<Record<keyof typeof READY, number | null>> }) {
  const sqls: string[] = [];
  const query = vi.fn(async (sql: string) => {
    sqls.push(sql);
    if (sql.includes('FOR UPDATE')) return { rows: [{ status: state.status ?? 'review' }] };
    if (sql.startsWith('SELECT 1 FROM project_closeouts')) return { rows: state.closed ? [{}] : [] };
    if (sql.includes('AS progress_percent')) return { rows: [{ ...READY, ...state.readiness }] };
    if (sql.includes('INSERT INTO project_closeouts'))
      return {
        rows: [
          {
            delivered_at: '2026-12-26T00:00:00Z',
            delivery_notes: 'ok',
            warranty_months: 12,
            warranty_until: '2027-12-26T00:00:00Z',
            signer_name: 'Ana',
          },
        ],
      };
    return { rows: [] };
  });
  const db = { query: vi.fn(), transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn({ query })) };
  return { repo: new CloseoutRepository(db as never), sqls };
}

describe('Cierre de obra', () => {
  it.each([
    [{ closed: true }, 'ALREADY_CLOSED'],
    [{ readiness: { pending_expenses: 1 } }, 'CLOSEOUT_PENDING'],
    [{ readiness: { pending_change_orders: 1 } }, 'CLOSEOUT_PENDING'],
    [{ readiness: { open_time_entries: 1 } }, 'CLOSEOUT_PENDING'],
    [{ readiness: { progress_percent: 99 } }, 'CLOSEOUT_PENDING'],
    [{ status: 'active' }, 'INVALID_TRANSITION'],
  ])('con %o responde 409 %s sin insertar', async (state, code) => {
    const { repo, sqls } = repoWith(state);
    await expect(repo.close('t1', 'p1', 'u1', input)).rejects.toMatchObject({ status: 409, code });
    expect(sqls.some((sql) => sql.includes('INSERT'))).toBe(false);
  });

  it('el 409 nombra todos los bloqueos', async () => {
    const { repo } = repoWith({
      readiness: { progress_percent: 80, open_time_entries: 2, pending_change_orders: 1, pending_expenses: 3 },
    });
    await expect(repo.close('t1', 'p1', 'u1', input)).rejects.toMatchObject({
      message:
        'No se puede entregar la obra: el avance de la obra es del 80 % (debe ser 100 %); 2 turnos sin marcar salida; 1 orden de cambio pendiente; 3 gastos pendientes de aprobación.',
    });
  });

  it('sin tareas medibles no bloquea por avance', async () => {
    const { repo } = repoWith({ readiness: { progress_percent: null } });
    await expect(repo.close('t1', 'p1', 'u1', input)).resolves.toMatchObject({ signerName: 'Ana' });
  });

  it('checklist: el saldo solo viaja con márgenes y los turnos vencidos se barren antes', async () => {
    const readiness = { progressPercent: null, openTimeEntries: 0, pendingChangeOrders: 0, pendingExpenses: 0 };
    const repo = { readiness: vi.fn(async () => readiness), findProjectBudgetId: vi.fn(async () => null) };
    const payments = {
      listPayments: vi.fn(async () => []),
      approvedChangeOrderTotals: vi.fn(async () => new Map([['p1', 500]])),
    };
    const timeclock = { closeExpired: vi.fn() };
    const service = new CloseoutService(repo as never, payments as never, timeclock as never);
    expect((await service.checklist('t1', 'p1', false)).pendingBalance).toBeNull();
    expect(payments.listPayments).not.toHaveBeenCalled();
    expect((await service.checklist('t1', 'p1', true)).pendingBalance).toBe(500);
    expect(timeclock.closeExpired).toHaveBeenCalledWith('t1');
  });

  it('cierra y marca la obra como completada', async () => {
    const { repo, sqls } = repoWith({});
    await expect(repo.close('t1', 'p1', 'u1', input)).resolves.toMatchObject({ warrantyUntil: '2027-12-26T00:00:00Z' });
    expect(sqls.some((sql) => sql.includes("status = 'completed'"))).toBe(true);
  });

  it('sin márgenes la liquidación viaja en 0 (RN-001); sin cierre responde { closeout: null }', async () => {
    const closeout = { settlement: { contractTotal: 10, paidTotal: 5, pendingTotal: 5 } };
    const service = {
      get: vi.fn().mockResolvedValueOnce(closeout).mockResolvedValueOnce(null),
      checklist: vi.fn().mockResolvedValue({ pendingBalance: null }),
    };
    const controller = new CloseoutController(service as never);
    const auth = { tenantId: 't1', hasPermission: () => false } as never;
    const id = '11111111-1111-4111-8111-111111111111';
    expect((await controller.get(auth, id)).closeout?.settlement).toEqual({ contractTotal: 0, paidTotal: 0, pendingTotal: 0 });
    expect(await controller.get(auth, id)).toEqual({ closeout: null, checklist: { pendingBalance: null } });
    expect(service.checklist).toHaveBeenCalledWith('t1', id, false);
  });

  it('valida garantía y firma', () => {
    const body = { warrantyMonths: 0, signerName: 'Ana', signerIdNumber: '123', clientSignature: input.clientSignature };
    expect(CloseoutBody.safeParse(body).success).toBe(true);
    expect(CloseoutBody.safeParse({ ...body, warrantyMonths: 121 }).success).toBe(false);
    expect(CloseoutBody.safeParse({ ...body, clientSignature: 'x' }).success).toBe(false);
  });
});
