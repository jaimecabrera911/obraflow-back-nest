import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../common/http/api-error.js';
import type { DatabaseService } from '../database/database.service.js';
import { BranchesRepository } from './branches.repository.js';

// SQL y parámetros del PGRepository de Go, con DatabaseService mockeado.

const ROW = {
  id: '11111111-1111-4111-8111-111111111111',
  tenant_id: 't1',
  name: 'Casa Matriz',
  code: 'MATRIZ',
  is_default: true,
  status: 'active',
  address: null,
  city: 'Bogotá',
  phone: null,
  email: null,
  created_at: '2026-11-23 10:00:00+00',
  updated_at: '2026-11-23 10:00:00.5+00',
};

function mockDb() {
  const tx = { query: vi.fn() };
  const db = {
    query: vi.fn(),
    transaction: vi.fn(async (fn: (t: typeof tx) => Promise<unknown>) =>
      fn(tx),
    ),
  };
  return {
    db,
    tx,
    repo: new BranchesRepository(db as unknown as DatabaseService),
  };
}

describe('BranchesRepository', () => {
  it('lists with tenant filter, escaped ILIKE search and pagination params', async () => {
    const { db, repo } = mockDb();
    db.query
      .mockResolvedValueOnce({ rows: [{ count: 1 }] })
      .mockResolvedValueOnce({ rows: [ROW] });

    const res = await repo.list('t1', {
      status: 'active',
      search: 'a_b%',
      page: 2,
      limit: 5,
    });

    const [countSql, countArgs] = db.query.mock.calls[0];
    expect(countSql).toContain(
      'WHERE tenant_id = $1 AND status = $2 AND (name ILIKE $3 OR code ILIKE $3)',
    );
    expect(countArgs).toEqual(['t1', 'active', '%a\\_b\\%%']);

    const [listSql, listArgs] = db.query.mock.calls[1];
    expect(listSql).toContain('ORDER BY is_default DESC, name ASC');
    expect(listSql).toContain('LIMIT $4 OFFSET $5');
    expect(listArgs).toEqual(['t1', 'active', '%a\\_b\\%%', 5, 5]);

    expect(res.meta).toEqual({ page: 2, limit: 5, total: 1, totalPages: 1 });
    expect(res.data[0]).toMatchObject({
      tenantId: 't1',
      isDefault: true,
      createdAt: '2026-11-23T10:00:00Z',
      updatedAt: '2026-11-23T10:00:00.5Z',
    });
  });

  it('returns an empty array, never null, when there are no rows', async () => {
    const { db, repo } = mockDb();
    db.query
      .mockResolvedValueOnce({ rows: [{ count: 0 }] })
      .mockResolvedValueOnce({ rows: [] });
    const res = await repo.list('t1', { search: '', page: 1, limit: 20 });
    expect(res.data).toEqual([]);
    expect(res.meta.totalPages).toBe(0);
  });

  it('maps a unique violation on insert to BRANCH_CODE_ALREADY_EXISTS (409)', async () => {
    const { db, repo } = mockDb();
    db.query.mockRejectedValueOnce(
      Object.assign(new Error('dup'), { code: '23505' }),
    );
    const err = await repo
      .create('t1', {
        name: 'Norte',
        code: 'NORTE',
        address: null,
        city: null,
        phone: null,
        email: null,
      })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).code).toBe('BRANCH_CODE_ALREADY_EXISTS');
    expect((err as ApiError).getStatus()).toBe(409);
  });

  it('updates only the columns that were sent, plus updated_at', async () => {
    const { db, repo } = mockDb();
    db.query.mockResolvedValueOnce({ rows: [ROW] });
    await repo.update('11111111-1111-4111-8111-111111111111', 't1', {
      name: 'Nueva',
      address: null,
    });
    const [sql, args] = db.query.mock.calls[0];
    expect(sql).toContain('SET updated_at = $1, name = $2, address = $3');
    expect(sql).toContain('WHERE id = $4 AND tenant_id = $5');
    expect(args).toHaveLength(5);
    expect(args.slice(1)).toEqual([
      'Nueva',
      null,
      '11111111-1111-4111-8111-111111111111',
      't1',
    ]);
  });

  it('set-default clears the old default and sets the new one in one transaction', async () => {
    const { db, tx, repo } = mockDb();
    tx.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ ...ROW, is_default: true }] });

    const res = await repo.setDefault(
      '11111111-1111-4111-8111-111111111111',
      't1',
    );

    expect(db.transaction).toHaveBeenCalledTimes(1);
    expect(tx.query.mock.calls[0][0]).toContain('SET is_default = false');
    expect(tx.query.mock.calls[0][1][1]).toBe('t1');
    expect(tx.query.mock.calls[1][0]).toContain('SET is_default = true');
    expect(res.isDefault).toBe(true);
  });

  it('set-default throws (so the transaction rolls back) when the branch is not in this tenant', async () => {
    const { tx, repo } = mockDb();
    tx.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });
    const err = await repo
      .setDefault('22222222-2222-4222-8222-222222222222', 't2')
      .catch((e: unknown) => e);
    expect((err as ApiError).getStatus()).toBe(404);
    expect((err as ApiError).code).toBe('NOT_FOUND');
  });

  it('counts references only in crm_clients, scoped by tenant', async () => {
    const { db, repo } = mockDb();
    db.query.mockResolvedValueOnce({ rows: [{ count: 2 }] });
    await expect(repo.countReferences('id', 't1')).resolves.toBe(2);
    expect(db.query.mock.calls[0][0]).toContain(
      'FROM crm_clients WHERE branch_id = $1 AND tenant_id = $2',
    );
  });
});
