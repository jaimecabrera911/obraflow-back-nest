import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../common/http/api-error.js';
import type { CostingRepository } from './costing.repository.js';
import { CostingService, round2 } from './costing.service.js';
import type { CostingChapter, Expense, ChangeOrder } from './costing.types.js';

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
    updateExpense: vi.fn(),
    deleteExpense: vi.fn().mockResolvedValue(true),
    createExpenseReceipt: vi.fn(),
    findExpenseReceiptFile: vi.fn().mockResolvedValue({
      contentType: 'image/jpeg',
      data: Buffer.from('jpeg-bytes'),
    }),
    createChangeOrder: vi.fn(),
    updateChangeOrderStatus: vi.fn(),
    ...overrides,
  };
  const service = new CostingService(repo as unknown as CostingRepository);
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
  receiptUrl: 'data:image/jpeg;base64,abc',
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
      remaining: 130,
      utilizationPct: 88.6,
    });
  });

  it('rounds half away from zero like Go math.Round', () => {
    expect(round2(-0.125)).toBe(-0.13);
    expect(round2(0.125)).toBe(0.13);
    expect(round2(75)).toBe(75);
  });

  it('rejects expense without receipt photo (RN-003)', async () => {
    const { repo, service } = makeService();

    await expectApiError(
      service.createExpense('t1', 'p1', 'u1', {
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

    const res = await service.createExpense('t1', 'p1', 'u1', {
      ...EXPENSE_INPUT,
      chapterId: `  ${CHAPTER_ID}  `,
    });

    expect(res.amount).toBe(50000);
    expect(res.vendor).toBe('Proveedor Local');
    expect(repo.createExpense).toHaveBeenCalledWith(
      't1',
      'p1',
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

    await service.createExpense('t1', 'p1', 'u1', {
      ...EXPENSE_INPUT,
      chapterId: 'ch-otro',
    });

    expect(repo.createExpense).toHaveBeenCalledWith(
      't1',
      'p1',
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

    await service.createExpense('t1', 'p1', 'u1', {
      ...EXPENSE_INPUT,
      chapterId: 'ch-otro',
      budgetItemId: '  item-123  ',
    });

    expect(repo.findBudgetItemChapterName).toHaveBeenCalledWith(
      't1',
      'p1',
      'item-123',
    );
    expect(repo.createExpense).toHaveBeenCalledWith(
      't1',
      'p1',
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
      service.createExpense('t1', 'p1', 'u1', {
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

    const res = await service.updateExpense('t1', 'p1', 'exp-1', {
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
      service.updateExpense('t1', 'p1', 'exp-1', {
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
      service.updateExpense('t1', 'p1', 'exp-x', EXPENSE_INPUT),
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
      service.updateChangeOrderStatus('t1', 'p1', 'co-x', 'approved', null),
      404,
      'NOT_FOUND',
      'Orden de cambio no encontrada',
    );
  });
});
