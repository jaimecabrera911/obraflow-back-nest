import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../common/http/api-error.js';
import type { PaymentsRepository } from './payments.repository.js';
import { PaymentsService } from './payments.service.js';
import type { PaymentDto, PaymentsProjectRow } from './payments.types.js';

function svc(repo: Partial<Record<keyof PaymentsRepository, unknown>>) {
  return new PaymentsService(repo as unknown as PaymentsRepository, { resolveMethodName: vi.fn(async (_t: string, name: string) => name.trim()), assertMethodId: vi.fn(), companyAccount: vi.fn() } as never);
}

const project: PaymentsProjectRow = {
  id: 'p1',
  code: 'OB-1',
  name: 'Casa',
  address: 'Calle 1',
  client_name: 'Ana',
  status: 'active',
  currency: 'COP',
  budget_id: null,
};

const payment: PaymentDto = {
  id: 'pay1',
  projectId: 'p1',
  amount: 1000,
  method: 'Efectivo',
  date: '2026-12-19',
  reference: null,
  bankId: null,
  bankName: null,
  bankAccountId: null,
  createdAt: '2026-12-19T15:00:00.000Z',
  voidedAt: null,
  voidReason: null,
};

function expectApiError(result: Promise<unknown>, code: string, status: number) {
  return result.then(
    () => {
      throw new Error('expected rejection');
    },
    (err: unknown) => {
      expect(err).toBeInstanceOf(ApiError);
      expect((err as ApiError).code).toBe(code);
      expect((err as ApiError).getStatus()).toBe(status);
    },
  );
}

describe('PaymentsService', () => {
  it('registrar en una obra inexistente da 404', async () => {
    const s = svc({ findProject: vi.fn().mockResolvedValue(null) });
    await expectApiError(
      s.createPayment('t1', 'p1', 'u1', { amount: 10, method: 'Efectivo' }),
      'NOT_FOUND',
      404,
    );
  });

  it('rechaza fechas futuras del abono', async () => {
    const s = svc({ findProject: vi.fn().mockResolvedValue(project) });
    await expectApiError(
      s.createPayment('t1', 'p1', 'u1', { amount: 10, method: 'Efectivo', date: '2999-01-01' }),
      'VALIDATION_ERROR',
      400,
    );
  });

  it('normaliza la referencia vacía a null y guarda la fecha de hoy por defecto', async () => {
    const addPayment = vi.fn().mockResolvedValue(payment);
    const s = svc({ findProject: vi.fn().mockResolvedValue(project), addPayment });
    await s.createPayment('t1', 'p1', 'u1', { amount: 10, method: 'Efectivo', reference: '   ' });
    expect(addPayment).toHaveBeenCalledWith(
      't1',
      'p1',
      'u1',
      expect.objectContaining({ amount: 10, method: 'Efectivo', reference: null }),
    );
    expect(addPayment.mock.calls[0][3].date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('valida que el banco exista y esté activo', async () => {
    const inactive = svc({
      findProject: vi.fn().mockResolvedValue(project),
      findBank: vi.fn().mockResolvedValue({ id: 'b1', name: 'Banco X', isActive: false }),
    });
    await expectApiError(
      inactive.createPayment('t1', 'p1', 'u1', {
        amount: 10,
        method: 'Transferencia',
        bankId: 'b1',
      }),
      'VALIDATION_ERROR',
      400,
    );

    const addPayment = vi.fn().mockResolvedValue({ ...payment, bankId: 'b1', bankName: 'Banco X' });
    const active = svc({
      findProject: vi.fn().mockResolvedValue(project),
      findBank: vi.fn().mockResolvedValue({ id: 'b1', name: 'Banco X', isActive: true }),
      addPayment,
    });
    await active.createPayment('t1', 'p1', 'u1', {
      amount: 10,
      method: 'Transferencia',
      bankId: 'b1',
    });
    expect(addPayment).toHaveBeenCalledWith(
      't1',
      'p1',
      'u1',
      expect.objectContaining({ bankId: 'b1' }),
    );
  });

  it('no permite editar ni anular un abono ya anulado', async () => {
    const voided = { ...payment, voidedAt: '2026-12-20T00:00:00.000Z', voidReason: 'Error' };
    const s = svc({ findPayment: vi.fn().mockResolvedValue(voided) });
    await expectApiError(
      s.updatePayment('t1', 'p1', 'pay1', { amount: 500 }),
      'PAYMENT_VOIDED',
      409,
    );
    await expectApiError(
      s.voidPayment('t1', 'p1', 'pay1', 'u1', 'Otro motivo'),
      'PAYMENT_VOIDED',
      409,
    );
  });

  it('anular exige motivo', async () => {
    const s = svc({ findPayment: vi.fn().mockResolvedValue(payment) });
    await expectApiError(
      s.voidPayment('t1', 'p1', 'pay1', 'u1', '   '),
      'VALIDATION_ERROR',
      400,
    );
  });

  it('eliminar un abono inexistente (legacy) da 404', async () => {
    const s = svc({ deletePayment: vi.fn().mockResolvedValue(false) });
    await expectApiError(s.legacyDelete('t1', 'p1', 'pay1'), 'NOT_FOUND', 404);
  });

  it('legacyAdd responde con la forma antigua del abono', async () => {
    const s = svc({ findProject: vi.fn().mockResolvedValue(project), addPayment: vi.fn().mockResolvedValue(payment) });
    await expect(
      s.legacyAdd('t1', 'p1', 'u1', { amount: 1000, method: 'Efectivo', date: '2026-12-19' }),
    ).resolves.toEqual({ id: 'pay1', amount: 1000, method: 'Efectivo', date: '2026-12-19' });
  });
});

describe('PaymentsService: órdenes de cambio', () => {
  const repo = () => ({
    findProject: vi.fn().mockResolvedValue(project),
    listProjects: vi.fn().mockResolvedValue([project]),
    findBudgetsByIds: vi.fn().mockResolvedValue(new Map()),
    listPayments: vi.fn().mockResolvedValue([payment]),
    listPaymentsForProjects: vi.fn().mockResolvedValue(new Map([['p1', [payment]]])),
    approvedChangeOrderTotals: vi.fn().mockResolvedValue(new Map([['p1', 5000]])),
  });

  it('entran en el resumen, el detalle y el estado de cuenta', async () => {
    const s = svc(repo());
    const expected = { contractTotal: 5000, changeOrdersTotal: 5000, pendingBalance: 4000 };
    expect((await s.overview('t1')).items[0]).toMatchObject(expected);
    expect(await s.detail('t1', 'p1')).toMatchObject(expected);
    expect((await s.statementInput('t1', 'p1')).contractValue).toBe(5000);
  });
});
