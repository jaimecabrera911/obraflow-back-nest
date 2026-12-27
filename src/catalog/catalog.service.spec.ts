import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../common/http/api-error.js';
import { CatalogController } from './catalog.controller.js';
import { CatalogRepository } from './catalog.repository.js';
import { DEFAULT_SEED_ITEMS } from './catalog.seed.js';
import { CatalogService } from './catalog.service.js';
import type { CatalogItem, SaveCatalogItemInput } from './catalog.types.js';
import { AuthContext } from '../security/auth-context.js';

// Port de TestCatalogHandler (internal/catalog/catalog_test.go): seed idempotente, 404 y 204.
// El repositorio se simula con un fake en memoria, igual que fakeRepo del Go.

const ITEM_ID = '44444444-4444-4444-8444-444444444444';
const MISSING_ID = '55555555-5555-4555-8555-555555555555';
const AUTH = new AuthContext('u1', 't1', 's1', 'r1', new Set(['budgets.margins.view']));

function fakeRepo(initial: CatalogItem[] = []) {
  const items: CatalogItem[] = [...initial];
  let deleted = false;
  let seq = 0;
  const repo = {
    items,
    setDeleted(value: boolean) {
      deleted = value;
    },
    list: vi.fn(async () => [...items]),
    create: vi.fn(
      async (_tenant: string, _user: string, input: SaveCatalogItemInput) => {
        seq += 1;
        const now = '2026-12-10T09:00:00Z';
        const item: CatalogItem = {
          id:
            input.id ??
            `aaaaaaaa-aaaa-4aaa-8aaa-${String(seq).padStart(12, '0')}`,
          code: input.code,
          name: input.name,
          category: input.category,
          unit: input.unit,
          unitCost: input.unitCost,
          suggestedSupplier: input.suggestedSupplier,
          notes: input.notes,
          priceIncludesTax: false,
          kind: 'insumo',
          groupId: null,
          groupName: null,
          groupPath: null,
          subgroup: null,
          brand: null,
          color: null,
          finish: null,
          swatchHex: null,
          offers: [],
          priceMin: null,
          priceMax: null,
          suggestedPrice: null,
          priceSource: null,
          taxes: [],
          unitCostBeforeTax: 0,
          unitCostWithTax: 0,
          taxPercentage: 0,
          createdAt: now,
          updatedAt: now,
        };
        items.push(item);
        return item;
      },
    ),
    update: vi.fn(
      async (id: string, _tenant: string, input: SaveCatalogItemInput) => {
        const found = items.find((it) => it.id === id);
        if (!found) return null;
        Object.assign(found, {
          code: input.code,
          name: input.name,
          category: input.category,
          unit: input.unit,
          unitCost: input.unitCost,
          suggestedSupplier: input.suggestedSupplier,
          notes: input.notes,
        });
        return found;
      },
    ),
    delete: vi.fn(async () => deleted),
  };
  return repo;
}

function serviceWith(repo: ReturnType<typeof fakeRepo>) {
  return new CatalogService(repo as unknown as CatalogRepository);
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

describe('CatalogService (port de TestCatalogHandler)', () => {
  it('seed inserts every default item and a second call does not duplicate codes', async () => {
    const repo = fakeRepo();
    const svc = serviceWith(repo);

    const first = await svc.seedDefaults('t1', 'u1');
    expect(first).toHaveLength(DEFAULT_SEED_ITEMS.length);
    expect(repo.items).toHaveLength(DEFAULT_SEED_ITEMS.length);

    await svc.seedDefaults('t1', 'u1');
    expect(repo.items).toHaveLength(DEFAULT_SEED_ITEMS.length);
  });

  it('update of an existing item returns it; a missing id gives 404 NOT_FOUND', async () => {
    const repo = fakeRepo([
      {
        id: ITEM_ID,
        code: 'M-01',
        name: 'Cemento Gris',
        category: 'material',
        unit: 'un',
        unitCost: 3450000,
        suggestedSupplier: null,
        notes: null,
        priceIncludesTax: false,
        kind: 'insumo',
        groupId: null,
        groupName: null,
        groupPath: null,
        subgroup: null,
        brand: null,
        color: null,
        finish: null,
        swatchHex: null,
        offers: [],
        priceMin: null,
        priceMax: null,
        suggestedPrice: null,
        priceSource: null,
        taxes: [],
        unitCostBeforeTax: 3450000,
        unitCostWithTax: 3450000,
        taxPercentage: 0,
        createdAt: '2026-12-10T09:00:00Z',
        updatedAt: '2026-12-10T09:00:00Z',
      },
    ]);
    const svc = serviceWith(repo);
    const input: SaveCatalogItemInput = {
      code: null,
      name: 'Arena',
      category: 'material',
      unit: 'kg',
      unitCost: 5000000,
      suggestedSupplier: null,
      notes: null,
    };

    const updated = await svc.update('t1', ITEM_ID, input);
    expect(updated.name).toBe('Arena');
    expect(updated.unitCost).toBe(5000000);

    const err = await apiErrorOf(svc.update('t1', MISSING_ID, input));
    expect(err.getStatus()).toBe(404);
    expect(err.code).toBe('NOT_FOUND');
    expect(err.message).toBe('El insumo no existe');
  });

  it('delete returns 404 when nothing was deleted and resolves when it was', async () => {
    const repo = fakeRepo();
    const svc = serviceWith(repo);

    repo.setDeleted(true);
    await expect(svc.delete('t1', ITEM_ID)).resolves.toBeUndefined();

    repo.setDeleted(false);
    const err = await apiErrorOf(svc.delete('t1', ITEM_ID));
    expect(err.getStatus()).toBe(404);
  });

  it('create maps a unique violation (duplicate id) to 409 CONFLICT', async () => {
    const repo = fakeRepo();
    repo.create.mockRejectedValueOnce(
      Object.assign(new Error('dup'), { code: '23505' }),
    );
    const err = await apiErrorOf(
      serviceWith(repo).create('t1', 'u1', {
        id: ITEM_ID,
        code: null,
        name: 'Arena',
        category: 'material',
        unit: 'kg',
        unitCost: 0,
        suggestedSupplier: null,
        notes: null,
      }),
    );
    expect(err.getStatus()).toBe(409);
    expect(err.code).toBe('CONFLICT');
    expect(err.message).toBe('Ya existe un insumo con ese ID');
  });
});

describe('CatalogController presentation', () => {
  it('omits code, suggestedSupplier and notes when they are null, like Go omitempty', async () => {
    const repo = fakeRepo();
    const controller = new CatalogController(serviceWith(repo));
    const created = (await controller.create(AUTH, {
      name: 'Arena lavada',
      category: 'material',
      unit: 'm³',
      unitCost: 8500000,
      code: null,
      suggestedSupplier: 'Cantera',
      notes: undefined,
      taxIds: undefined,
      groupId: undefined,
      id: undefined,
    })) as Record<string, unknown>;

    expect(created).not.toHaveProperty('code');
    expect(created).not.toHaveProperty('notes');
    expect(created.suggestedSupplier).toBe('Cantera');
    expect(created.unitCost).toBe(8500000);
  });

  it('list responds with { data: [] } when the tenant has no items', async () => {
    const controller = new CatalogController(serviceWith(fakeRepo()));
    await expect(
      controller.list(AUTH, {
        category: '',
        search: '',
        kind: '',
        groupId: '',
        supplierId: '',
        availability: '',
      }),
    ).resolves.toEqual({ data: [] });
  });
});

describe('CatalogController unified catalog', () => {
  const OFFER = {
    offeringId: 'o1',
    supplierId: 's1',
    supplierName: 'Madecentro',
    supplierSku: 'MC-RD-15RH',
    leadTimeDays: 1,
    minOrderQty: 1,
    availability: 'in_stock' as const,
    stockQuantity: 42,
    unitPrice: 188000,
    isPreferred: true,
    isBestPrice: true,
    notes: null,
  };

  async function listWith(permissions: string[]) {
    const repo = fakeRepo();
    await serviceWith(repo).create('t1', 'u1', {
      code: 'ACA-TAB-015',
      name: 'Melamina RH 15mm',
      category: 'material',
      unit: 'lámina',
      unitCost: 188000,
      suggestedSupplier: null,
      notes: null,
      kind: 'acabado',
    });
    repo.items[0] = {
      ...repo.items[0],
      kind: 'acabado',
      groupName: 'Tableros',
      swatchHex: '#A67B5B',
      offers: [OFFER],
      priceMin: 188000,
      priceMax: 212000,
      suggestedPrice: 188000,
      priceSource: 'preferred' as const,
    };
    const controller = new CatalogController(serviceWith(repo));
    const auth = new AuthContext('u1', 't1', 's1', 'r1', new Set(permissions));
    const res = await controller.list(auth, {
      category: '',
      search: '',
      kind: 'acabado',
      groupId: '',
      supplierId: '',
      availability: '',
    });
    return res.data[0] as Record<string, any>;
  }

  it('shows supplier offers and the price range to users who can see prices', async () => {
    const item = await listWith(['budgets.margins.view']);
    expect(item).toMatchObject({
      kind: 'acabado',
      groupName: 'Tableros',
      swatchHex: '#A67B5B',
      supplierCount: 1,
      priceMin: 188000,
      priceMax: 212000,
      suggestedPrice: 188000,
      priceSource: 'preferred',
    });
    expect(item.offers[0]).toMatchObject({
      unitPrice: 188000,
      isBestPrice: true,
    });
  });

  it('hides supplier prices from users without budgets.margins.view', async () => {
    const item = await listWith([]);
    expect(item).not.toHaveProperty('priceMin');
    expect(item).not.toHaveProperty('priceMax');
    expect(item).not.toHaveProperty('suggestedPrice');
    expect(item).not.toHaveProperty('priceSource');
    expect(item.supplierCount).toBe(1);
    expect(item.offers[0]).not.toHaveProperty('unitPrice');
    expect(item.offers[0]).not.toHaveProperty('isBestPrice');
    expect(item.offers[0].supplierName).toBe('Madecentro');
  });
});
