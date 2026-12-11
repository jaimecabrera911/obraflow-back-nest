import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../common/http/api-error.js';
import { BranchesRepository } from './branches.repository.js';
import { BranchesService } from './branches.service.js';
import type { Branch } from './branches.types.js';

// Port de TestBranchesService (internal/branches/branches_test.go).

const TENANT = 't1';

function branch(overrides: Partial<Branch> = {}): Branch {
  return {
    id: 'b1',
    tenantId: TENANT,
    name: 'Sucursal',
    code: 'SUC',
    isDefault: false,
    status: 'active',
    address: null,
    city: null,
    phone: null,
    email: null,
    createdAt: '2026-12-10T09:00:00Z',
    updatedAt: '2026-12-10T09:00:00Z',
    ...overrides,
  };
}

function fakeRepo(
  parts: {
    branch?: Branch | null;
    byCode?: Branch | null;
    refs?: number;
    deleteError?: unknown;
  } = {},
) {
  return {
    list: vi.fn(),
    findById: vi.fn().mockResolvedValue(parts.branch ?? null),
    findByCode: vi.fn().mockResolvedValue(parts.byCode ?? null),
    create: vi.fn(
      async (tenantId: string, input: { name: string; code: string }) =>
        branch({ id: 'b-new', tenantId, name: input.name, code: input.code }),
    ),
    update: vi.fn(async (id: string) => branch({ id })),
    setDefault: vi.fn(async (id: string) => branch({ id, isDefault: true })),
    delete: vi.fn(async () => {
      if (parts.deleteError) throw parts.deleteError;
    }),
    countReferences: vi.fn().mockResolvedValue(parts.refs ?? 0),
  };
}

function service(parts: Parameters<typeof fakeRepo>[0] = {}) {
  const repo = fakeRepo(parts);
  return {
    repo,
    svc: new BranchesService(repo as unknown as BranchesRepository),
  };
}

async function apiErrorOf(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (err) {
    if (err instanceof ApiError) return err;
    throw err;
  }
  throw new Error('se esperaba un error');
}

describe('BranchesService', () => {
  it('rejects duplicate code on create', async () => {
    const { svc, repo } = service({ byCode: branch({ id: 'b0' }) });
    const err = await apiErrorOf(
      svc.create(TENANT, {
        name: 'Norte',
        code: 'NORTE',
        address: null,
        city: null,
        phone: null,
        email: null,
      }),
    );
    expect(err.code).toBe('BRANCH_CODE_ALREADY_EXISTS');
    expect(err.getStatus()).toBe(409);
    expect(repo.create).not.toHaveBeenCalled();
  });

  it('cannot deactivate or delete default branch', async () => {
    const { svc } = service({
      branch: branch({ id: 'b1', isDefault: true, status: 'active' }),
    });
    const deactivate = await apiErrorOf(
      svc.update(TENANT, 'b1', { status: 'inactive' }),
    );
    expect(deactivate.code).toBe('CANNOT_DEACTIVATE_DEFAULT_BRANCH');
    expect(deactivate.getStatus()).toBe(409);

    const remove = await apiErrorOf(svc.delete(TENANT, 'b1'));
    expect(remove.code).toBe('CANNOT_DELETE_DEFAULT_BRANCH');
    expect(remove.getStatus()).toBe(409);
  });

  it('cannot set inactive branch as default', async () => {
    const { svc } = service({
      branch: branch({ id: 'b1', status: 'inactive' }),
    });
    const err = await apiErrorOf(svc.setDefault(TENANT, 'b1'));
    expect(err.getStatus()).toBe(400);
    expect(err.code).toBe('BRANCH_INACTIVE');
  });

  it('cannot delete branch in use', async () => {
    const { svc } = service({
      branch: branch({ id: 'b2', isDefault: false }),
      refs: 3,
    });
    const err = await apiErrorOf(svc.delete(TENANT, 'b2'));
    expect(err.code).toBe('BRANCH_IN_USE');
    expect(err.getStatus()).toBe(409);
  });

  // Casos añadidos (no están en el Go de tests).

  it('answers 404 NOT_FOUND for a branch of another tenant (lookup is scoped by tenant)', async () => {
    const { svc, repo } = service({ branch: null });
    const err = await apiErrorOf(svc.getById('t2', 'b1'));
    expect(err.getStatus()).toBe(404);
    expect(err.code).toBe('NOT_FOUND');
    expect(repo.findById).toHaveBeenCalledWith('b1', 't2');
  });

  it('maps a foreign key violation on delete to BRANCH_IN_USE', async () => {
    const { svc } = service({
      branch: branch({ id: 'b2' }),
      deleteError: Object.assign(new Error('fk'), { code: '23503' }),
    });
    const err = await apiErrorOf(svc.delete(TENANT, 'b2'));
    expect(err.code).toBe('BRANCH_IN_USE');
  });

  it('rejects renaming the code to one used by another branch', async () => {
    const { svc } = service({
      branch: branch({ id: 'b1', code: 'NORTE' }),
      byCode: branch({ id: 'b9', code: 'SUR' }),
    });
    const err = await apiErrorOf(svc.update(TENANT, 'b1', { code: 'SUR' }));
    expect(err.code).toBe('BRANCH_CODE_ALREADY_EXISTS');
  });

  it('allows keeping the same code with different case', async () => {
    const { svc, repo } = service({
      branch: branch({ id: 'b1', code: 'NORTE' }),
      byCode: branch({ id: 'b1', code: 'NORTE' }),
    });
    await svc.update(TENANT, 'b1', { code: 'norte' });
    expect(repo.findByCode).not.toHaveBeenCalled();
    expect(repo.update).toHaveBeenCalledWith('b1', TENANT, { code: 'norte' });
  });

  it('returns the current branch without a transaction when it is already default', async () => {
    const current = branch({ id: 'b1', isDefault: true });
    const { svc, repo } = service({ branch: current });
    await expect(svc.setDefault(TENANT, 'b1')).resolves.toEqual(current);
    expect(repo.setDefault).not.toHaveBeenCalled();
  });
});
