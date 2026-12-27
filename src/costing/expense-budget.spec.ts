import { describe, expect, it, vi } from 'vitest';
import { CostingRepository } from './costing.repository.js';
import { expenseApproval } from './expense-budget.js';

const at = (amount: number, chapterId: string | null = 'ch1') => ({ amount, chapterId });
const headroom = { budget: 1000, spent: 800 };

describe('RN-002: gasto dentro del presupuesto', () => {
  it('aprueba hasta el tope y deja pendiente lo que excede', () => {
    expect(expenseApproval(at(200), null, headroom)).toBe('approved');
    expect(expenseApproval(at(200.01), null, headroom)).toBe('pending');
  });

  it('editar sin subir el gasto sigue aprobado aunque ya esté excedido', () => {
    const over = { budget: 100, spent: 500 };
    expect(expenseApproval(at(300), at(300), over)).toBe('approved');
    expect(expenseApproval(at(299), at(300), over)).toBe('approved');
    expect(expenseApproval(at(301), at(300), over)).toBe('pending');
  });

  it('trasladar a otro capítulo cuenta como gasto nuevo allí; quitar el capítulo no sube el total', () => {
    const over = { budget: 100, spent: 500 };
    expect(expenseApproval(at(300, 'ch2'), at(300, 'ch1'), over)).toBe('pending');
    expect(expenseApproval(at(300, null), at(300, 'ch1'), over)).toBe('approved');
  });
});

describe('CostingRepository: guardia de presupuesto en la misma transacción', () => {
  const input = { chapterId: 'ch1', amount: 500, concept: 'x' } as never;

  function fakeDb(approved: boolean) {
    const sqls: string[] = [];
    const inserted: unknown[] = [];
    const query = vi.fn(async (sql: string, params: unknown[] = []) => {
      sqls.push(sql);
      if (sql.includes('INSERT INTO project_expenses')) inserted.push(params[19]); // approval_status
      if (sql.includes('FOR UPDATE OF p')) return { rows: [{ approved }] };
      if (sql.includes('AS budget')) return { rows: [{ budget: 100, spent: 0 }] };
      return { rows: [] };
    });
    const db = { query: vi.fn(), transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn({ query })) };
    return { repo: new CostingRepository(db as never), sqls, inserted };
  }

  it('con presupuesto aprobado guarda el exceso como pendiente', async () => {
    const { repo, inserted } = fakeDb(true);
    await repo.createExpense('t1', 'p1', 'u1', input).catch(() => undefined);
    expect(inserted).toEqual(['pending']);
  });

  it('sin presupuesto aprobado no limita', async () => {
    const { repo, sqls } = fakeDb(false);
    await repo.createExpense('t1', 'p1', 'u1', input).catch(() => undefined);
    expect(sqls.some((sql) => sql.includes('AS budget'))).toBe(false);
    expect(sqls.some((sql) => sql.includes('INSERT INTO project_expenses'))).toBe(true);
  });
});
