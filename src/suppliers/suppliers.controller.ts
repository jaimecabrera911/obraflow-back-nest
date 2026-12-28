import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  PipeTransform,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiError, validationError } from '../common/http/api-error.js';
import { parseUuid } from '../common/http/helpers.js';
import { ZodValidationPipe } from '../common/validation/zod-validation.pipe.js';
import { AuthContext } from '../security/auth-context.js';
import { CurrentAuth, RequirePermissions } from '../security/decorators.js';
import {
  ListSuppliersQuery,
  type ListSuppliersQueryInput,
  SaveOfferingBody,
  type SaveOfferingBodyInput,
  SaveSupplierBody,
  type SaveSupplierBodyInput,
  SummaryQuery,
  type SummaryQueryInput,
} from './suppliers.schemas.js';
import { SuppliersService } from './suppliers.service.js';
import type {
  SaveSupplierInput,
  Supplier,
  SupplierOffering,
} from './suppliers.types.js';

/** Quien no ve márgenes (RN-001) tampoco ve ni fija precios de proveedor. */
const PRICE_PERMISSION = 'budgets.margins.view';
const BANK_PERMISSION = 'suppliers.manage';

class UuidPipe implements PipeTransform<string, string> {
  constructor(private readonly message: string) {}
  transform(value: string): string {
    return parseUuid(value, this.message);
  }
}
const supplierIdPipe = () =>
  new UuidPipe('El ID del proveedor debe ser un UUID válido');
const offeringIdPipe = () =>
  new UuidPipe('El ID de la oferta debe ser un UUID válido');
const itemIdPipe = () =>
  new UuidPipe('El ID del insumo debe ser un UUID válido');

/**
 * Los campos de texto NULL se omiten de la respuesta.
 * Los datos de pago solo salen para quien gestiona proveedores.
 */
export function presentSupplier(
  s: Supplier,
  canSeeBank: boolean,
): Record<string, unknown> {
  const out: Record<string, unknown> = {
    id: s.id,
    name: s.name,
    category: s.category,
    isActive: s.isActive,
    offeringsCount: s.offeringsCount,
    contacts: s.contacts,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
  };
  if (s.tradeName !== null) out.tradeName = s.tradeName;
  if (s.categoryId !== null) out.categoryId = s.categoryId;
  if (s.categoryName !== null) out.categoryName = s.categoryName;
  if (s.departmentId !== null) out.departmentId = s.departmentId;
  if (s.departmentName !== null) out.departmentName = s.departmentName;
  if (s.cityId !== null) out.cityId = s.cityId;
  if (s.cityName !== null) out.cityName = s.cityName;
  if (s.address !== null) out.address = s.address;
  if (s.documentType !== null) out.documentType = s.documentType;
  if (s.taxId !== null) out.taxId = s.taxId;
  if (s.phone !== null) out.phone = s.phone;
  if (s.email !== null) out.email = s.email;
  if (canSeeBank && s.bankInfo !== null) out.bankInfo = s.bankInfo;
  if (s.preferredPaymentMethodId) out.preferredPaymentMethodId = s.preferredPaymentMethodId;
  if (s.preferredPaymentMethodName) out.preferredPaymentMethodName = s.preferredPaymentMethodName;
  if (s.notes !== null) out.notes = s.notes;
  return out;
}

function presentOffering(
  o: SupplierOffering,
  canSeePrice: boolean,
): Record<string, unknown> {
  const out: Record<string, unknown> = {
    id: o.id,
    supplierId: o.supplierId,
    supplierName: o.supplierName,
    supplierCategory: o.supplierCategory,
    itemType: 'catalog',
    catalogItemId: o.catalogItemId,
    itemName: o.itemName,
    itemCategory: o.itemCategory,
    itemUnit: o.itemUnit,
    isPreferred: o.isPreferred,
    availability: o.availability,
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
  };
  if (o.supplierPhone !== null) out.supplierPhone = o.supplierPhone;
  if (canSeePrice) out.unitPrice = o.unitPrice;
  if (o.supplierSku !== null) out.supplierSku = o.supplierSku;
  if (o.leadTimeDays !== null) out.leadTimeDays = o.leadTimeDays;
  if (o.minOrderQty !== null) out.minOrderQty = o.minOrderQty;
  if (o.stockQuantity !== null) out.stockQuantity = o.stockQuantity;
  if (o.notes !== null) out.notes = o.notes;
  return out;
}

function toSaveInput(body: SaveSupplierBodyInput): SaveSupplierInput {
  return {
    name: body.name,
    tradeName: body.tradeName,
    preferredPaymentMethodId: body.preferredPaymentMethodId,
    category: body.category,
    categoryId: body.categoryId,
    departmentId: body.departmentId ?? null,
    cityId: body.cityId ?? null,
    address: body.address ?? null,
    documentType: body.documentType ?? null,
    taxId: body.taxId ?? null,
    phone: body.phone ?? null,
    email: body.email ?? null,
    bankInfo: body.bankInfo ?? null,
    notes: body.notes ?? null,
    isActive: body.isActive ?? undefined,
    contacts: body.contacts ?? undefined,
  };
}

/** Rutas bajo /api/v1/suppliers. */
@Controller('suppliers')
export class SuppliersController {
  constructor(private readonly service: SuppliersService) {}

  @RequirePermissions('suppliers.view')
  @Get()
  async list(
    @CurrentAuth() auth: AuthContext,
    @Query(new ZodValidationPipe(ListSuppliersQuery))
    query: ListSuppliersQueryInput,
  ) {
    const items = await this.service.list(auth.tenantId, query);
    const canSeeBank = auth.hasPermission(BANK_PERMISSION);
    return { data: items.map((s) => presentSupplier(s, canSeeBank)) };
  }

  @RequirePermissions('suppliers.manage')
  @Post()
  async create(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(SaveSupplierBody)) body: SaveSupplierBodyInput,
  ) {
    const s = await this.service.create(
      auth.tenantId,
      auth.userId,
      toSaveInput(body),
    );
    return presentSupplier(s, true);
  }

  @RequirePermissions('suppliers.view')
  @Get(':id')
  async detail(
    @CurrentAuth() auth: AuthContext,
    @Param('id', supplierIdPipe()) id: string,
  ) {
    const { supplier, offerings } = await this.service.get(auth.tenantId, id);
    const canSeePrice = auth.hasPermission(PRICE_PERMISSION);
    return {
      ...presentSupplier(supplier, auth.hasPermission(BANK_PERMISSION)),
      offerings: offerings.map((o) => presentOffering(o, canSeePrice)),
    };
  }

  @RequirePermissions('suppliers.manage')
  @Put(':id')
  async update(
    @CurrentAuth() auth: AuthContext,
    @Param('id', supplierIdPipe()) id: string,
    @Body(new ZodValidationPipe(SaveSupplierBody)) body: SaveSupplierBodyInput,
  ) {
    return presentSupplier(
      await this.service.update(auth.tenantId, id, toSaveInput(body)),
      true,
    );
  }

  @RequirePermissions('suppliers.manage')
  @Delete(':id')
  @HttpCode(204)
  async remove(
    @CurrentAuth() auth: AuthContext,
    @Param('id', supplierIdPipe()) id: string,
  ): Promise<void> {
    await this.service.delete(auth.tenantId, id);
  }

  /** Alta o actualización de la oferta (proveedor, insumo). Requiere poder ver precios. */
  @RequirePermissions('suppliers.manage')
  @Post(':id/offerings')
  async upsertOffering(
    @CurrentAuth() auth: AuthContext,
    @Param('id', supplierIdPipe()) id: string,
    @Body(new ZodValidationPipe(SaveOfferingBody)) body: SaveOfferingBodyInput,
  ) {
    if (!auth.hasPermission(PRICE_PERMISSION)) {
      throw new ApiError(
        403,
        'FORBIDDEN',
        'No tienes permiso para fijar precios de proveedores',
      );
    }
    if (body.designCatalogItemId && !body.catalogItemId) {
      throw validationError('Datos inválidos', [
        {
          path: 'designCatalogItemId',
          message:
            'Las ofertas de acabados aún no están disponibles; use catalogItemId',
        },
      ]);
    }
    if (!body.catalogItemId) {
      throw validationError('Datos inválidos', [
        { path: 'catalogItemId', message: 'El insumo es obligatorio' },
      ]);
    }
    const offering = await this.service.upsertOffering(auth.tenantId, id, {
      catalogItemId: body.catalogItemId,
      unitPrice: body.unitPrice,
      supplierSku: body.supplierSku ?? null,
      leadTimeDays: body.leadTimeDays ?? null,
      isPreferred: body.isPreferred ?? false,
      minOrderQty: body.minOrderQty ?? null,
      availability: body.availability ?? 'on_request',
      stockQuantity: body.stockQuantity ?? null,
      notes: body.notes ?? null,
    });
    return presentOffering(offering, true);
  }

  @RequirePermissions('suppliers.manage')
  @Delete(':id/offerings/:offeringId')
  @HttpCode(204)
  async removeOffering(
    @CurrentAuth() auth: AuthContext,
    @Param('id', supplierIdPipe()) id: string,
    @Param('offeringId', offeringIdPipe()) offeringId: string,
  ): Promise<void> {
    await this.service.deleteOffering(auth.tenantId, id, offeringId);
  }

  /** Gasto histórico con el proveedor. Son cifras de costos: exige también costing.view. */
  @RequirePermissions('suppliers.view', 'costing.view')
  @Get(':id/summary')
  summary(
    @CurrentAuth() auth: AuthContext,
    @Param('id', supplierIdPipe()) id: string,
    @Query(new ZodValidationPipe(SummaryQuery)) query: SummaryQueryInput,
  ) {
    return this.service.expenseSummary(auth.tenantId, id, query.projectId);
  }
}

/** GET /catalog/:id/suppliers: proveedores que ofrecen un insumo, preferido y más barato primero. */
@Controller('catalog')
export class CatalogSuppliersController {
  constructor(private readonly service: SuppliersService) {}

  @RequirePermissions('suppliers.view', 'catalog.view')
  @Get(':id/suppliers')
  async list(
    @CurrentAuth() auth: AuthContext,
    @Param('id', itemIdPipe()) id: string,
  ) {
    const offerings = await this.service.listByCatalogItem(auth.tenantId, id);
    const canSeePrice = auth.hasPermission(PRICE_PERMISSION);
    return { data: offerings.map((o) => presentOffering(o, canSeePrice)) };
  }
}
