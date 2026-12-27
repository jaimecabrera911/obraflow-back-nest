import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../common/http/api-error.js';
import type { CostingRepository } from './costing.repository.js';
import { CostingService, round2 } from './costing.service.js';
import type { CostingChapter, Expense, ChangeOrder } from './costing.types.js';

const PROJECT = '11111111-1111-4111-8111-111111111111';
const RECEIPT_ID = '22222222-2222-4222-8222-222222222222';
const RECEIPT = `/crm/projects/${PROJECT}/expense-receipts/${RECEIPT_ID}/file`;

const SIGNATURE = { signerName: 'Ana', signerIdNumber: '123', signaturePng: 'data:image/png;base64,AA', ip: '1', userAgent: 'x' };

/** Repositorio simulado con vi.fn(): equivale al fakeCostingRepo de Go. */
function makeService(overrides: Partial<Record<string, unknown>> = {}) {
  const repo = {
    projectExists: vi.fn().mockResolvedValue(true),
    chapterExists: vi.fn().mockResolvedValue(false),
    findBudgetItemChapterName: vi.fn().mockResolvedValue(null),
    findCostingChapterIdByName: vi.fn().mockResolvedValue(null),
    listChapters: vi.fn().mockResolvedValue([]),
    listExpenses: vi.fn().mockResolvedValue([]),
    listChangeOrders: vi.fn().mockResolvedValue([]),
    createChapter: vi.fn(),
    createExpense: vi.fn(),
    findExpenseByClientRequest: vi.fn().mockResolvedValue(null),
    findExpenseStatus: vi.fn().mockResolvedValue('approved'),
    findProjectName: vi.fn().mockResolvedValue('Cocina'),
    updateExpense: vi.fn(),
    deleteExpense: vi.fn().mockResolvedValue(true),
    createExpenseReceipt: vi.fn(),
    findExpenseReceiptFile: vi.fn().mockResolvedValue({
      contentType: 'image/jpeg',
      data: Buffer.from('jpeg-bytes'),
    }),
    createChangeOrder: vi.fn(),
    updateChangeOrderStatus: vi.fn(),
    changeOrderExists: vi.fn().mockResolvedValue(false),
    expenseReceiptExists: vi.fn().mockResolvedValue(true),
    findExpenseReceiptUrl: vi.fn().mockResolvedValue(RECEIPT),
    findApprovedBudgetChapters: vi.fn().mockResolvedValue(null),
    ...overrides,
  };
  const service = new CostingService(repo as unknown as CostingRepository, { notify: vi.fn() } as never);
  return { repo, service };
}

function chapter(partial: Partial<CostingChapter>): CostingChapter {
  return {
    id: 'ch-1',
    name: 'Capítulo',
    orderIndex: 1,
    baseCost: 0,
    changeOrdersCost: 0,
    currentBudget: 0,
    actualSpent: 0,
    variance: 0,
    utilizationPct: 0,
    status: '',
    ...partial,
  };
}

function expense(partial: Partial<Expense>): Expense {
  return {
    approvalStatus: 'approved',
    id: 'e1',
    projectId: 'p1',
    chapterId: null,
    concept: 'Gasto',
    category: 'material',
    registeredBy: 'Usuario',
    amount: 0,
    quantity: 1,
    unit: 'un',
    unitPrice: 0,
    taxPercentage: 0,
    receiptUrl: 'data:image/jpeg;base64,abc',
    vendor: 'Proveedor Local',
    date: '2026-12-10',
    createdAt: '2026-12-10T09:00:00Z',
    ...partial,
  };
}

function changeOrder(partial: Partial<ChangeOrder>): ChangeOrder {
  return {
    id: 'co1',
    projectId: 'p1',
    chapterId: null,
    title: 'Adicional',
    description: '',
    costAmount: 0,
    saleAmount: 1,
    status: 'pending_signature',
    requestedBy: 'Usuario',
    createdAt: '2026-12-10T09:00:00Z',
    ...partial,
  };
}

async function expectApiError(
  promise: Promise<unknown>,
  status: number,
  code: string,
  message?: string,
): Promise<void> {
  const err = await promise.then(
    () => {
      throw new Error('expected rejection');
    },
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(ApiError);
  const apiErr = err as ApiError;
  expect(apiErr.getStatus()).toBe(status);
  expect(apiErr.code).toBe(code);
  if (message !== undefined) expect(apiErr.message).toBe(message);
}

const CHAPTER_ID = 'ch-1';
const EXPENSE_INPUT = {
  chapterId: null,
  concept: 'Cemento',
  category: 'material',
  registeredBy: '',
  amount: 50000,
  receiptUrl: RECEIPT,
  vendor: '',
  date: '',
  notes: null,
};

describe('CostingService', () => {
  it('computes costing summary and chapter statuses', async () => {
    const { service } = makeService({
      listChapters: vi.fn().mockResolvedValue([
        chapter({
          id: CHAPTER_ID,
          name: 'Demoliciones',
          orderIndex: 1,
          baseCost: 1000,
        }),
      ]),
      listExpenses: vi
        .fn()
        .mockResolvedValue([
          expense({ id: 'e1', chapterId: CHAPTER_ID, amount: 900 }),
        ]),
      listChangeOrders: vi.fn().mockResolvedValue([
        changeOrder({
          id: 'co1',
          chapterId: CHAPTER_ID,
          costAmount: 200,
          status: 'approved',
        }),
        changeOrder({
          id: 'co2',
          chapterId: CHAPTER_ID,
          costAmount: 500,
          status: 'pending_signature',
        }),
      ]),
    });

    const res = await service.getProjectCosting('t1', 'p1');

    expect(res.summary).toEqual({
      totalBudget: 1200,
      totalSpent: 900,
      pendingSpent: 0,
      remaining: 300,
      utilizationPct: 75,
    });
    expect(res.chapters[0].status).toBe('normal');
    expect(res.chapters[0].changeOrdersCost).toBe(200);
    expect(res.chapters[0].variance).toBe(300);
  });

  it('marks chapters as warning/danger by utilization and keeps unallocated amounts in totals', async () => {
    const { service } = makeService({
      listChapters: vi
        .fn()
        .mockResolvedValue([
          chapter({ id: 'a', baseCost: 1000 }),
          chapter({ id: 'b', baseCost: 100 }),
        ]),
      listExpenses: vi
        .fn()
        .mockResolvedValue([
          expense({ id: 'e1', chapterId: 'a', amount: 850 }),
          expense({ id: 'e2', chapterId: 'b', amount: 150 }),
          expense({ id: 'e3', chapterId: null, amount: 10 }),
        ]),
      listChangeOrders: vi.fn().mockResolvedValue([
        changeOrder({
          id: 'co1',
          chapterId: null,
          costAmount: 40,
          status: 'approved',
        }),
        changeOrder({
          id: 'co2',
          chapterId: null,
          costAmount: 99,
          status: 'rejected',
        }),
      ]),
    });

    const res = await service.getProjectCosting('t1', 'p1');

    expect(res.chapters.map((c) => c.status)).toEqual(['warning', 'danger']);
    expect(res.summary).toEqual({
      totalBudget: 1140,
      totalSpent: 1010,
      pendingSpent: 0,
      remaining: 130,
      utilizationPct: 88.6,
    });
  });

  it('rounds half away from zero like Go math.Round', () => {
    expect(round2(-0.125)).toBe(-0.13);
    expect(round2(0.125)).toBe(0.13);
    expect(round2(75)).toBe(75);
  });

  it('devuelve el gasto ya creado al repetir clientRequestId', async () => {
    const stored = expense({ projectId: PROJECT });
    const { repo, service } = makeService({ findExpenseByClientRequest: vi.fn().mockResolvedValue(stored) });
    const input = { clientRequestId: RECEIPT_ID } as Parameters<typeof service.createExpense>[3];

    await expect(service.createExpense('t1', PROJECT, 'u1', input)).resolves.toBe(stored);
    expect(repo.findExpenseByClientRequest).toHaveBeenCalledWith('t1', RECEIPT_ID);
    expect(repo.createExpense).not.toHaveBeenCalled();
  });

  it('no entrega el gasto de otra obra por un clientRequestId repetido', async () => {
    const { service } = makeService({
      findExpenseByClientRequest: vi.fn().mockResolvedValue(expense({ projectId: 'otra' })),
    });
    const input = { clientRequestId: RECEIPT_ID } as Parameters<typeof service.createExpense>[3];

    await expect(service.createExpense('t1', PROJECT, 'u1', input)).rejects.toMatchObject({
      code: 'CLIENT_REQUEST_ID_CONFLICT',
    });
  });

  it('rejects expense without receipt photo (RN-003)', async () => {
    const { repo, service } = makeService();

    await expectApiError(
      service.createExpense('t1', PROJECT, 'u1', {
        ...EXPENSE_INPUT,
        receiptUrl: '   ',
      }),
      400,
      'RECEIPT_REQUIRED',
      'Es obligatorio adjuntar la fotografía del comprobante o factura (RN-003)',
    );
    expect(repo.createExpense).not.toHaveBeenCalled();
  });

  it('creates valid expense with default vendor and registeredBy', async () => {
    const { repo, service } = makeService({
      chapterExists: vi.fn().mockResolvedValue(true),
      createExpense: vi
        .fn()
        .mockImplementation(async (_t, _p, _u, input) => expense({ ...input })),
    });

    const res = await service.createExpense('t1', PROJECT, 'u1', {
      ...EXPENSE_INPUT,
      chapterId: `  ${CHAPTER_ID}  `,
    });

    expect(res.amount).toBe(50000);
    expect(res.vendor).toBe('Proveedor Local');
    expect(repo.createExpense).toHaveBeenCalledWith(
      't1',
      PROJECT,
      'u1',
      expect.objectContaining({
        chapterId: CHAPTER_ID,
        registeredBy: 'Usuario',
        vendor: 'Proveedor Local',
      }),
    );
  });

  it('discards an unknown chapter silently', async () => {
    const { repo, service } = makeService({
      chapterExists: vi.fn().mockResolvedValue(false),
      createExpense: vi
        .fn()
        .mockImplementation(async (_t, _p, _u, input) => expense({ ...input })),
    });

    await service.createExpense('t1', PROJECT, 'u1', {
      ...EXPENSE_INPUT,
      chapterId: 'ch-otro',
    });

    expect(repo.createExpense).toHaveBeenCalledWith(
      't1',
      PROJECT,
      'u1',
      expect.objectContaining({ chapterId: null }),
    );
  });

  it('links an expense to a budget item and resolves its costing chapter', async () => {
    const { repo, service } = makeService({
      chapterExists: vi.fn().mockResolvedValue(true),
      findBudgetItemChapterName: vi.fn().mockResolvedValue('Demoliciones'),
      findCostingChapterIdByName: vi.fn().mockResolvedValue('ch-budget'),
      createExpense: vi
        .fn()
        .mockImplementation(async (_t, _p, _u, input) => expense({ ...input })),
    });

    await service.createExpense('t1', PROJECT, 'u1', {
      ...EXPENSE_INPUT,
      chapterId: 'ch-otro',
      budgetItemId: '  item-123  ',
    });

    expect(repo.findBudgetItemChapterName).toHaveBeenCalledWith(
      't1',
      PROJECT,
      'item-123',
    );
    expect(repo.createExpense).toHaveBeenCalledWith(
      't1',
      PROJECT,
      'u1',
      expect.objectContaining({
        budgetItemId: 'item-123',
        chapterId: 'ch-budget',
      }),
    );
  });

  it('rejects an expense linked to a budget item outside the project budget', async () => {
    const { repo, service } = makeService({
      findBudgetItemChapterName: vi.fn().mockResolvedValue(null),
    });

    await expectApiError(
      service.createExpense('t1', PROJECT, 'u1', {
        ...EXPENSE_INPUT,
        budgetItemId: 'item-x',
      }),
      400,
      'VALIDATION_ERROR',
      'La partida seleccionada no pertenece al presupuesto del proyecto',
    );
    expect(repo.createExpense).not.toHaveBeenCalled();
  });

  it('updates valid expense', async () => {
    const { service } = makeService({
      chapterExists: vi.fn().mockResolvedValue(true),
      updateExpense: vi
        .fn()
        .mockImplementation(async (_t, _p, id, input) =>
          expense({ id, ...input }),
        ),
    });

    const res = await service.updateExpense('t1', PROJECT, 'exp-1', {
      ...EXPENSE_INPUT,
      concept: 'Cemento corregido',
      amount: 60000,
      chapterId: CHAPTER_ID,
    });

    expect(res.id).toBe('exp-1');
    expect(res.concept).toBe('Cemento corregido');
    expect(res.amount).toBe(60000);
  });

  it('rejects expense update without receipt photo (RN-003)', async () => {
    const { repo, service } = makeService();

    await expectApiError(
      service.updateExpense('t1', PROJECT, 'exp-1', {
        ...EXPENSE_INPUT,
        receiptUrl: '',
      }),
      400,
      'RECEIPT_REQUIRED',
    );
    expect(repo.updateExpense).not.toHaveBeenCalled();
  });

  it('returns not found when updating a missing expense', async () => {
    const { service } = makeService({
      updateExpense: vi.fn().mockResolvedValue(null),
    });

    await expectApiError(
      service.updateExpense('t1', PROJECT, 'exp-x', EXPENSE_INPUT),
      404,
      'NOT_FOUND',
      'Gasto no encontrado',
    );
  });

  it('deletes existing expense', async () => {
    const { service } = makeService();

    await expect(
      service.deleteExpense('t1', 'p1', 'exp-1'),
    ).resolves.toBeUndefined();
  });

  it('returns not found when deleting missing expense', async () => {
    const { service } = makeService({
      deleteExpense: vi.fn().mockResolvedValue(false),
    });

    await expectApiError(
      service.deleteExpense('t1', 'p1', 'exp-missing'),
      404,
      'NOT_FOUND',
      'Gasto no encontrado',
    );
  });

  it('uploads expense receipt and returns the protected URL', async () => {
    const { repo, service } = makeService({
      createExpenseReceipt: vi
        .fn()
        .mockImplementation(async (_t, projectId, _u, contentType, data) => ({
          id: 'receipt-1',
          projectId,
          url: `/crm/projects/${projectId}/expense-receipts/receipt-1/file`,
          contentType,
          fileSize: data.length,
          createdAt: '2026-12-10T09:00:00Z',
        })),
    });

    const res = await service.uploadExpenseReceipt(
      't1',
      'p1',
      'u1',
      'image/jpeg',
      Buffer.from('jpeg-bytes'),
    );

    expect(res.url).toBe('/crm/projects/p1/expense-receipts/receipt-1/file');
    expect(res.fileSize).toBe('jpeg-bytes'.length);
    expect(repo.createExpenseReceipt).toHaveBeenCalledWith(
      't1',
      'p1',
      'u1',
      'image/jpeg',
      expect.any(Buffer),
    );
  });

  it('rejects receipt upload for missing project', async () => {
    const { repo, service } = makeService({
      projectExists: vi.fn().mockResolvedValue(false),
    });

    await expectApiError(
      service.uploadExpenseReceipt(
        't1',
        'p1',
        'u1',
        'image/jpeg',
        Buffer.from('jpeg-bytes'),
      ),
      404,
      'NOT_FOUND',
      'Proyecto no encontrado',
    );
    expect(repo.createExpenseReceipt).not.toHaveBeenCalled();
  });

  it('returns receipt file bytes', async () => {
    const { service } = makeService();

    const file = await service.getExpenseReceiptFile('t1', 'p1', 'receipt-1');

    expect(file.contentType).toBe('image/jpeg');
    expect(file.data.toString()).toBe('jpeg-bytes');
  });

  it('returns not found for a receipt of another tenant or project', async () => {
    const { service } = makeService({
      findExpenseReceiptFile: vi.fn().mockResolvedValue(null),
    });

    await expectApiError(
      service.getExpenseReceiptFile('t2', 'p1', 'receipt-1'),
      404,
      'NOT_FOUND',
      'El comprobante no existe',
    );
  });

  it('validates chapter name and base cost in that order', async () => {
    const { service } = makeService();

    await expectApiError(
      service.createChapter('t1', 'p1', {
        name: '   ',
        baseCost: 10,
        orderIndex: null,
      }),
      400,
      'VALIDATION_ERROR',
      'El nombre de la sección es obligatorio',
    );
    await expectApiError(
      service.createChapter('t1', 'p1', {
        name: 'Obra gris',
        baseCost: -1,
        orderIndex: null,
      }),
      400,
      'VALIDATION_ERROR',
      'El presupuesto base debe ser mayor o igual a cero',
    );
  });

  it('validates change order title and amounts', async () => {
    const { service } = makeService();
    const base = {
      chapterId: null,
      title: 'Extra',
      description: '',
      costAmount: 0,
      saleAmount: 10,
      requestedBy: '',
    };

    await expectApiError(
      service.createChangeOrder('t1', 'p1', 'u1', { ...base, title: ' ' }),
      400,
      'VALIDATION_ERROR',
      'El título de la orden de cambio es obligatorio',
    );
    await expectApiError(
      service.createChangeOrder('t1', 'p1', 'u1', { ...base, saleAmount: 0 }),
      400,
      'VALIDATION_ERROR',
      'El valor de venta al cliente debe ser mayor a cero',
    );
    await expectApiError(
      service.createChangeOrder('t1', 'p1', 'u1', { ...base, costAmount: -1 }),
      400,
      'VALIDATION_ERROR',
      'El costo estimado no puede ser negativo',
    );
  });

  it('applies change order defaults', async () => {
    const { repo, service } = makeService({
      createChangeOrder: vi
        .fn()
        .mockImplementation(async (_t, _p, _u, input) =>
          changeOrder({ ...input }),
        ),
    });

    await service.createChangeOrder('t1', 'p1', 'u1', {
      chapterId: null,
      title: '  Extra  ',
      description: ' ',
      costAmount: 0,
      saleAmount: 10,
      requestedBy: '',
    });

    expect(repo.createChangeOrder).toHaveBeenCalledWith(
      't1',
      'p1',
      'u1',
      expect.objectContaining({
        title: 'Extra',
        description: 'Modificación o adicional solicitado en obra.',
        requestedBy: 'Usuario',
      }),
    );
  });

  it('returns not found when approving a missing change order', async () => {
    const { service } = makeService({
      updateChangeOrderStatus: vi.fn().mockResolvedValue(null),
    });

    await expectApiError(
      service.updateChangeOrderStatus('t1', 'p1', 'co-x', 'approved', SIGNATURE),
      404,
      'NOT_FOUND',
      'Orden de cambio no encontrada',
    );
  });
});

describe('CostingService: comprobante real, costo base bloqueado y estado de la orden de cambio', () => {
  it.each([
    'file:///tmp/foto.jpg',
    'data:image/jpeg;base64,abc',
    `/crm/projects/${RECEIPT_ID}/expense-receipts/${RECEIPT_ID}/file`,
  ])('rechaza como comprobante %s', async (receiptUrl) => {
    const { repo, service } = makeService();
    await expectApiError(
      service.createExpense('t1', PROJECT, 'u1', { ...EXPENSE_INPUT, receiptUrl }),
      400,
      'RECEIPT_NOT_FOUND',
    );
    expect(repo.createExpense).not.toHaveBeenCalled();
  });

  it('rechaza un comprobante que no existe en la empresa, al crear y al cambiarlo', async () => {
    const { repo, service } = makeService({
      expenseReceiptExists: vi.fn().mockResolvedValue(false),
      findExpenseReceiptUrl: vi.fn().mockResolvedValue('file:///antiguo.jpg'),
    });
    await expectApiError(service.createExpense('t1', PROJECT, 'u1', EXPENSE_INPUT), 400, 'RECEIPT_NOT_FOUND');
    await expectApiError(service.updateExpense('t1', PROJECT, 'e1', EXPENSE_INPUT), 400, 'RECEIPT_NOT_FOUND');
    expect(repo.expenseReceiptExists).toHaveBeenCalledWith('t1', PROJECT, RECEIPT_ID);
    expect(repo.updateExpense).not.toHaveBeenCalled();
  });

  it('al editar conserva una referencia antigua que no cambia', async () => {
    const { service } = makeService({
      findExpenseReceiptUrl: vi.fn().mockResolvedValue('file:///antiguo.jpg'),
      updateExpense: vi.fn().mockResolvedValue(expense({})),
    });
    await expect(
      service.updateExpense('t1', PROJECT, 'e1', { ...EXPENSE_INPUT, receiptUrl: 'file:///antiguo.jpg' }),
    ).resolves.toBeDefined();
  });

  const approved = [{ name: 'Demolición', items: [{ quantity: 2, unitCostInternal: 500 }] }];
  const locked = (existing: CostingChapter[] = []) =>
    makeService({
      findApprovedBudgetChapters: vi.fn().mockResolvedValue(approved),
      listChapters: vi.fn().mockResolvedValue(existing),
    });

  it.each([
    ['sección nueva con costo', 'Extra', 100, []],
    ['costo distinto al del presupuesto', 'Demolicion', 9999, []],
    ['sección ya trasladada', 'Demolicion', 1000, [chapter({ name: 'Demolición' })]],
  ])('presupuesto aprobado: %s -> 409 BUDGET_LOCKED', async (_l, name, baseCost, existing) => {
    const { repo, service } = locked(existing);
    await expectApiError(
      service.createChapter('t1', PROJECT, { name, baseCost, orderIndex: null }),
      409,
      'BUDGET_LOCKED',
    );
    expect(repo.createChapter).not.toHaveBeenCalled();
  });

  it('presupuesto aprobado: admite sección sin costo y el traslado de una sección del presupuesto', async () => {
    const { repo, service } = locked();
    await service.createChapter('t1', PROJECT, { name: 'Imprevistos', baseCost: 0, orderIndex: null });
    await service.createChapter('t1', PROJECT, { name: 'demolicion', baseCost: 1000, orderIndex: null });
    expect(repo.createChapter).toHaveBeenCalledTimes(2);
  });

  it('aprobar o rechazar una orden ya resuelta -> 409 CHANGE_ORDER_NOT_PENDING', async () => {
    const { service } = makeService({
      updateChangeOrderStatus: vi.fn().mockResolvedValue(null),
      changeOrderExists: vi.fn().mockResolvedValue(true),
    });
    for (const status of ['approved', 'rejected'] as const) {
      await expectApiError(
        service.updateChangeOrderStatus('t1', PROJECT, 'co1', status, status === 'approved' ? SIGNATURE : null),
        409,
        'CHANGE_ORDER_NOT_PENDING',
      );
    }
  });
});

describe('RN-002: aprobación interna de órdenes de cambio', () => {
  it('sin firma no se aprueba y no toca el repositorio', async () => {
    const { repo, service } = makeService();
    await expect(service.updateChangeOrderStatus('t1', PROJECT, 'co1', 'approved', null)).rejects.toMatchObject({
      code: 'SIGNATURE_REQUIRED',
    });
    expect(repo.updateChangeOrderStatus).not.toHaveBeenCalled();
  });
});

describe('CostingService: aprobaciones y solicitudes', () => {
  it('los gastos pendientes o rechazados no cuentan como ejecutado', async () => {
    const { service } = makeService({
      listExpenses: vi.fn().mockResolvedValue([
        expense({ id: 'a', amount: 10 }),
        expense({ id: 'b', amount: 20, approvalStatus: 'pending' }),
        expense({ id: 'c', amount: 40, approvalStatus: 'rejected' }),
      ]),
    });
    expect((await service.getProjectCosting('t1', 'p1')).summary).toMatchObject({ totalSpent: 10, pendingSpent: 20 });
  });

  it('solo se revisa un gasto pendiente', async () => {
    const { service } = makeService({ reviewExpense: vi.fn().mockResolvedValue(null) });
    await expect(service.reviewExpense('t1', 'p1', 'e1', 'approved', 'u1')).rejects.toMatchObject({
      code: 'EXPENSE_NOT_PENDING',
    });
  });

  it('cotizar una orden ya resuelta es 409', async () => {
    const { service } = makeService({
      quoteChangeOrder: vi.fn().mockResolvedValue(null),
      changeOrderExists: vi.fn().mockResolvedValue(true),
    });
    await expect(service.quoteChangeOrder('t1', 'p1', 'co', { costAmount: 1, saleAmount: 2 })).rejects.toMatchObject({
      code: 'CHANGE_ORDER_NOT_PENDING',
    });
  });

  it('sin costing.manage solo devuelve los gastos propios, con los totales de la obra', async () => {
    const listExpenses = vi.fn(async (_t: string, _p: string, by?: string) =>
      by ? [expense({ id: 'mine', amount: 10 })] : [expense({ id: 'mine', amount: 10 }), expense({ id: 'other', amount: 20 })],
    );
    const { service } = makeService({ listExpenses });
    const costing = await service.getProjectCosting('t1', 'p1', 'u1');
    expect(costing.expenses.map((e) => e.id)).toEqual(['mine']);
    expect(costing.summary.totalSpent).toBe(30);
  });

  it('obra entregada: 409 al registrar un gasto, y el comprobante ajeno es 404', async () => {
    const { service } = makeService({
      isProjectCompleted: vi.fn().mockResolvedValue(true),
      isOwnReceipt: vi.fn().mockResolvedValue(false),
    });
    await expect(service.createExpense('t1', 'p1', 'u1', {} as never, false)).rejects.toMatchObject({ code: 'PROJECT_CLOSED' });
    await expect(service.getExpenseReceiptFile('t1', 'p1', 'r1', 'u1')).rejects.toMatchObject({ status: 404 });
  });
});
