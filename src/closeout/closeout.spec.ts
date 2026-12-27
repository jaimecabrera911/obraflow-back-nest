import { describe, expect, it, vi } from 'vitest';
import { CloseoutController, CloseoutBody } from './closeout.controller.js';
import { CloseoutRepository } from './closeout.repository.js';

const input = {
  deliveryNotes: 'ok',
  warrantyMonths: 12,
  signerName: 'Ana',
  signerIdNumber: '123',
  clientSignature: 'data:image/png;base64,AAAA',
  ip: '1',
  userAgent: 'x',
};

function repoWith(state: { closed?: boolean; pending?: boolean; status?: string }) {
  const sqls: string[] = [];
  const query = vi.fn(async (sql: string) => {
    sqls.push(sql);
    if (sql.includes('FOR UPDATE')) return { rows: [{ status: state.status ?? 'review' }] };
    if (sql.startsWith('SELECT 1 FROM project_closeouts')) return { rows: state.closed ? [{}] : [] };
    if (sql.includes('AS pending')) return { rows: [{ pending: state.pending ?? false }] };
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
    [{ pending: true }, 'CLOSEOUT_PENDING'],
    [{ status: 'active' }, 'INVALID_TRANSITION'],
  ])('con %o responde 409 %s sin insertar', async (state, code) => {
    const { repo, sqls } = repoWith(state);
    await expect(repo.close('t1', 'p1', 'u1', input)).rejects.toMatchObject({ status: 409, code });
    expect(sqls.some((sql) => sql.includes('INSERT'))).toBe(false);
  });

  it('cierra y marca la obra como completada', async () => {
    const { repo, sqls } = repoWith({});
    await expect(repo.close('t1', 'p1', 'u1', input)).resolves.toMatchObject({ warrantyUntil: '2027-12-26T00:00:00Z' });
    expect(sqls.some((sql) => sql.includes("status = 'completed'"))).toBe(true);
  });

  it('sin márgenes la liquidación viaja en 0 (RN-001); sin cierre responde { closeout: null }', async () => {
    const closeout = { settlement: { contractTotal: 10, paidTotal: 5, pendingTotal: 5 } };
    const service = { get: vi.fn().mockResolvedValueOnce(closeout).mockResolvedValueOnce(null) };
    const controller = new CloseoutController(service as never);
    const auth = { tenantId: 't1', hasPermission: () => false } as never;
    const id = '11111111-1111-4111-8111-111111111111';
    expect((await controller.get(auth, id)).closeout?.settlement).toEqual({ contractTotal: 0, paidTotal: 0, pendingTotal: 0 });
    expect(await controller.get(auth, id)).toEqual({ closeout: null });
  });

  it('valida garantía y firma', () => {
    const body = { warrantyMonths: 0, signerName: 'Ana', signerIdNumber: '123', clientSignature: input.clientSignature };
    expect(CloseoutBody.safeParse(body).success).toBe(true);
    expect(CloseoutBody.safeParse({ ...body, warrantyMonths: 121 }).success).toBe(false);
    expect(CloseoutBody.safeParse({ ...body, clientSignature: 'x' }).success).toBe(false);
  });
});
