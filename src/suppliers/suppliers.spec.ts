import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../common/http/api-error.js';
import { AuthContext } from '../security/auth-context.js';
import { SuppliersController } from './suppliers.controller.js';
import {
  ListSuppliersQuery,
  SaveOfferingBody,
  SaveSupplierBody,
} from './suppliers.schemas.js';
import { SuppliersService } from './suppliers.service.js';
import type { SupplierCategoriesService } from './supplier-categories.service.js';
import type { SuppliersRepository } from './suppliers.repository.js';
import type { Supplier, SupplierOffering } from './suppliers.types.js';

const SUPPLIER_ID = '11111111-1111-4111-8111-111111111111';
const ITEM_ID = '8ded5a82-97d5-401b-b42c-7ce4cfb5cc42';
const NOW = '2026-12-17T10:00:00Z';
const CATEGORY_ID = '33333333-3333-4333-8333-333333333333';
const DEPARTMENT_ID = '44444444-4444-4444-8444-444444444444';
const CITY_ID = '55555555-5555-4555-8555-555555555555';

const SUPPLIER: Supplier = {
  contacts: [],
  id: SUPPLIER_ID,
  name: 'Ferretería Central',
  tradeName: null,
  preferredPaymentMethodId: null,
  preferredPaymentMethodName: null,
  category: 'material',
  categoryId: null,
  categoryName: null,
  departmentId: null,
  departmentName: null,
  cityId: null,
  cityName: null,
  address: null,
  documentType: null,
  taxId: null,
  phone: '3001234567',
  email: null,
  bankInfo: null,
  notes: null,
  isActive: true,
  offeringsCount: 1,
  createdAt: NOW,
  updatedAt: NOW,
};

const OFFERING: SupplierOffering = {
  id: '22222222-2222-4222-8222-222222222222',
  supplierId: SUPPLIER_ID,
  supplierName: 'Ferretería Central',
  supplierPhone: null,
  supplierCategory: 'material',
  catalogItemId: ITEM_ID,
  itemName: 'Cemento',
  itemCategory: 'material',
  itemUnit: 'bulto',
  unitPrice: 33000,
  supplierSku: '002',
  leadTimeDays: 3,
  isPreferred: false,
  minOrderQty: null,
  availability: 'on_request',
  stockQuantity: null,
  notes: null,
  createdAt: NOW,
  updatedAt: NOW,
};

function makeController(
  overrides: Partial<Record<keyof SuppliersRepository, unknown>> = {},
) {
  const repo = {
    get: vi.fn().mockResolvedValue(SUPPLIER),
    locationIsValid: vi.fn().mockResolvedValue(true),
    create: vi.fn().mockResolvedValue(SUPPLIER_ID),
    update: vi.fn().mockResolvedValue(true),
    catalogItemExists: vi.fn().mockResolvedValue(true),
    listOfferingsBySupplier: vi.fn().mockResolvedValue([OFFERING]),
    upsertOffering: vi.fn().mockResolvedValue(OFFERING),
    ...overrides,
  };
  const categories = {
    resolve: vi.fn().mockResolvedValue({
      id: CATEGORY_ID,
      code: 'material',
      name: 'Materiales',
    }),
  };
  const service = new SuppliersService(
    repo as unknown as SuppliersRepository,
    categories as unknown as SupplierCategoriesService,
    { assertMethodId: vi.fn() } as never,
  );
  return { repo, categories, controller: new SuppliersController(service) };
}

const auth = (...perms: string[]) =>
  new AuthContext('u1', 't1', 's1', 'r1', new Set(perms));

describe('suppliers schemas', () => {
  it('leaves the category empty (service defaults it) and trims optional text to null', () => {
    const body = SaveSupplierBody.parse({ name: '  Acme  ', phone: '  ' });
    expect(body.name).toBe('Acme');
    expect(body.category).toBeUndefined();
    expect(body.phone).toBeNull();
  });

  it('rejects short names', () => {
    expect(SaveSupplierBody.safeParse({ name: 'A' }).success).toBe(false);
  });

  it('accepts categoryId, departmentId and cityId as uuids and rejects bad ones', () => {
    const ok = SaveSupplierBody.parse({
      name: 'Acme',
      categoryId: CATEGORY_ID,
      departmentId: DEPARTMENT_ID,
      cityId: CITY_ID,
    });
    expect(ok.categoryId).toBe(CATEGORY_ID);
    expect(ok.cityId).toBe(CITY_ID);
    expect(
      SaveSupplierBody.safeParse({ name: 'Acme', cityId: 'x' }).success,
    ).toBe(false);
  });

  it('rejects negative prices and bad uuids in offerings', () => {
    expect(SaveOfferingBody.safeParse({ unitPrice: -1 }).success).toBe(false);
    expect(
      SaveOfferingBody.safeParse({ catalogItemId: 'x', unitPrice: 1 }).success,
    ).toBe(false);
    expect(
      SaveOfferingBody.safeParse({ catalogItemId: ITEM_ID, unitPrice: 33000 })
        .success,
    ).toBe(true);
  });

  it('parses includeInactive as a boolean', () => {
    expect(
      ListSuppliersQuery.parse({ includeInactive: 'true' }).includeInactive,
    ).toBe(true);
    expect(ListSuppliersQuery.parse({}).includeInactive).toBe(false);
  });
});

describe('SuppliersController offerings', () => {
  const body = SaveOfferingBody.parse({
    catalogItemId: ITEM_ID,
    unitPrice: 33000,
    supplierSku: '002',
    leadTimeDays: 3,
    isPreferred: false,
  });

  it('creates the offering for a user who can see prices', async () => {
    const { controller, repo } = makeController();
    const res = await controller.upsertOffering(
      auth('suppliers.manage', 'budgets.margins.view'),
      SUPPLIER_ID,
      body,
    );
    expect(res).toMatchObject({ unitPrice: 33000, itemType: 'catalog' });
    expect(repo.upsertOffering).toHaveBeenCalledWith(
      't1',
      SUPPLIER_ID,
      expect.objectContaining({ catalogItemId: ITEM_ID, unitPrice: 33000 }),
    );
  });

  it('forbids setting prices without budgets.margins.view (RN-001)', async () => {
    const { controller, repo } = makeController();
    await expect(
      controller.upsertOffering(auth('suppliers.manage'), SUPPLIER_ID, body),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(repo.upsertOffering).not.toHaveBeenCalled();
  });

  it('requires catalogItemId and rejects finish offerings for now', async () => {
    const { controller } = makeController();
    const perms = auth('suppliers.manage', 'budgets.margins.view');
    await expect(
      controller.upsertOffering(
        perms,
        SUPPLIER_ID,
        SaveOfferingBody.parse({ unitPrice: 1 }),
      ),
    ).rejects.toBeInstanceOf(ApiError);
    await expect(
      controller.upsertOffering(
        perms,
        SUPPLIER_ID,
        SaveOfferingBody.parse({ designCatalogItemId: ITEM_ID, unitPrice: 1 }),
      ),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('returns 404 when the supplier or the catalog item does not exist', async () => {
    const perms = auth('suppliers.manage', 'budgets.margins.view');
    const noSupplier = makeController({ get: vi.fn().mockResolvedValue(null) });
    await expect(
      noSupplier.controller.upsertOffering(perms, SUPPLIER_ID, body),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const noItem = makeController({
      catalogItemExists: vi.fn().mockResolvedValue(false),
    });
    await expect(
      noItem.controller.upsertOffering(perms, SUPPLIER_ID, body),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('SuppliersController detail', () => {
  it('hides unitPrice from users without budgets.margins.view', async () => {
    const { controller } = makeController();
    const res = (await controller.detail(
      auth('suppliers.view'),
      SUPPLIER_ID,
    )) as {
      offerings: Record<string, unknown>[];
    };
    expect(res.offerings[0]).not.toHaveProperty('unitPrice');
    expect(res.offerings[0]).toMatchObject({
      supplierSku: '002',
      leadTimeDays: 3,
    });
  });

  it('shows unitPrice and omits null text fields for finance roles', async () => {
    const { controller } = makeController();
    const res = (await controller.detail(
      auth('suppliers.view', 'budgets.margins.view'),
      SUPPLIER_ID,
    )) as { offerings: Record<string, unknown>[] } & Record<string, unknown>;
    expect(res.offerings[0].unitPrice).toBe(33000);
    expect(res).not.toHaveProperty('email');
    expect(res.phone).toBe('3001234567');
  });
});

describe('SuppliersController category and location', () => {
  const create = (c: ReturnType<typeof makeController>, body: unknown) =>
    c.controller.create(auth('suppliers.manage'), SaveSupplierBody.parse(body));

  it('saves the resolved category (id and code) with the supplier', async () => {
    const c = makeController();
    await create(c, { name: 'Acme', categoryId: CATEGORY_ID });
    expect(c.categories.resolve).toHaveBeenCalledWith(
      't1',
      expect.objectContaining({ categoryId: CATEGORY_ID }),
    );
    expect(c.repo.create).toHaveBeenCalledWith(
      't1',
      'u1',
      expect.objectContaining({
        category: 'material',
        categoryId: CATEGORY_ID,
      }),
    );
  });

  it('rejects a city that does not belong to the department', async () => {
    const c = makeController({
      locationIsValid: vi.fn().mockResolvedValue(false),
    });
    await expect(
      create(c, { name: 'Acme', departmentId: DEPARTMENT_ID, cityId: CITY_ID }),
    ).rejects.toMatchObject({ status: 400 });
    expect(c.repo.create).not.toHaveBeenCalled();
  });

  it('rejects an unknown category', async () => {
    const c = makeController();
    c.categories.resolve.mockRejectedValue(
      new ApiError(400, 'VALIDATION_ERROR', 'La categoría no existe'),
    );
    await expect(create(c, { name: 'Acme' })).rejects.toMatchObject({
      status: 400,
    });
    expect(c.repo.create).not.toHaveBeenCalled();
  });

  it('shows the category name and the location when present', async () => {
    const c = makeController({
      get: vi.fn().mockResolvedValue({
        ...SUPPLIER,
        categoryId: CATEGORY_ID,
        categoryName: 'Materiales',
        departmentId: DEPARTMENT_ID,
        departmentName: 'Antioquia',
        cityId: CITY_ID,
        cityName: 'Medellín',
      }),
    });
    const res = (await c.controller.detail(
      auth('suppliers.view'),
      SUPPLIER_ID,
    )) as Record<string, unknown>;
    expect(res).toMatchObject({
      categoryName: 'Materiales',
      departmentName: 'Antioquia',
      cityName: 'Medellín',
    });
  });
});

describe('nombre comercial del proveedor', () => {
  it('es opcional: omitido no cambia, vacío lo borra', () => {
    expect(SaveSupplierBody.parse({ name: 'Acme' }).tradeName).toBeUndefined();
    expect(SaveSupplierBody.parse({ name: 'Acme', tradeName: '  ' }).tradeName).toBeNull();
    expect(SaveSupplierBody.parse({ name: 'Acme', tradeName: ' La Bodega ' }).tradeName).toBe('La Bodega');
    expect(SaveSupplierBody.safeParse({ name: 'Acme', tradeName: 'x'.repeat(151) }).success).toBe(false);
  });
});
