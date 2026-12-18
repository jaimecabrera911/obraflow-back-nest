import { describe, expect, it, vi } from 'vitest';
import {
  categoryCode,
  DEFAULT_SUPPLIER_CATEGORIES,
  SupplierCategoriesService,
} from './supplier-categories.service.js';
import type { SupplierCategoriesRepository } from './supplier-categories.repository.js';

const ROW = {
  id: 'c1',
  code: 'material',
  name: 'Materiales / Ferretería',
  sortOrder: 1,
  isActive: true,
  supplierCount: 0,
};

function make(overrides: Record<string, unknown> = {}) {
  const repo = {
    list: vi.fn().mockResolvedValue([ROW]),
    get: vi.fn().mockResolvedValue(ROW),
    getByCode: vi.fn().mockResolvedValue(ROW),
    insertDefaults: vi.fn().mockResolvedValue(undefined),
    create: vi.fn().mockResolvedValue(ROW),
    update: vi.fn().mockResolvedValue(ROW),
    delete: vi.fn().mockResolvedValue(true),
    ...overrides,
  };
  return {
    repo,
    service: new SupplierCategoriesService(
      repo as unknown as SupplierCategoriesRepository,
    ),
  };
}

describe('SupplierCategoriesService', () => {
  it('seeds the default categories the first time a tenant lists', async () => {
    const list = vi.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([ROW]);
    const { repo, service } = make({ list });
    expect(await service.list('t1')).toEqual([ROW]);
    expect(repo.insertDefaults).toHaveBeenCalledWith(
      't1',
      DEFAULT_SUPPLIER_CATEGORIES,
    );
  });

  it('does not reseed when the tenant already has categories', async () => {
    const { repo, service } = make();
    await service.list('t1');
    expect(repo.insertDefaults).not.toHaveBeenCalled();
  });

  it('resolves by id, or by legacy code defaulting to general', async () => {
    const { repo, service } = make();
    await service.resolve('t1', { categoryId: 'c1' });
    expect(repo.get).toHaveBeenCalledWith('t1', 'c1');
    await service.resolve('t1', {});
    expect(repo.getByCode).toHaveBeenCalledWith('t1', 'general');
    await service.resolve('t1', { category: 'finish' });
    expect(repo.getByCode).toHaveBeenCalledWith('t1', 'finish');
  });

  it('answers 400 when the category does not exist', async () => {
    const { service } = make({ get: vi.fn().mockResolvedValue(null) });
    await expect(
      service.resolve('t1', { categoryId: 'zzz' }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('maps a duplicated name to 409', async () => {
    const { service } = make({
      create: vi.fn().mockRejectedValue({ code: '23505' }),
    });
    await expect(
      service.create('t1', { name: 'Materiales / Ferretería', isActive: true }),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('blocks deleting a category that has suppliers (409), 404 if missing', async () => {
    const blocked = make({
      delete: vi.fn().mockRejectedValue({ code: '23503' }),
    });
    await expect(blocked.service.delete('t1', 'c1')).rejects.toMatchObject({
      status: 409,
    });
    const missing = make({ delete: vi.fn().mockResolvedValue(false) });
    await expect(missing.service.delete('t1', 'c1')).rejects.toMatchObject({
      status: 404,
    });
  });

  it('builds a stable accent-free code with a short suffix', () => {
    expect(categoryCode('Ferretería Ñandú')).toMatch(
      /^ferreteria-nandu-[0-9a-f]{6}$/,
    );
    expect(categoryCode('***')).toMatch(/^cat-[0-9a-f]{6}$/);
  });
});
