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
import { parseUuid } from '../common/http/helpers.js';
import { ZodValidationPipe } from '../common/validation/zod-validation.pipe.js';
import { AuthContext } from '../security/auth-context.js';
import { CurrentAuth, RequirePermissions } from '../security/decorators.js';
import {
  CreateCatalogItemBody,
  type CreateCatalogItemBodyInput,
  ListCatalogQuery,
  type ListCatalogQueryInput,
  UpdateCatalogItemBody,
  type UpdateCatalogItemBodyInput,
} from './catalog.schemas.js';
import { CatalogService } from './catalog.service.js';
import type { CatalogItem, SaveCatalogItemInput } from './catalog.types.js';

const PRICE_PERMISSION = 'budgets.margins.view';
const ID_MESSAGE = 'El ID del insumo debe ser un UUID válido';

/** Valida el :id como UUID (400 VALIDATION_ERROR, path "id"), como httpx.ParseUUID de Go. */
class CatalogIdPipe implements PipeTransform<string, string> {
  transform(value: string): string {
    return parseUuid(value, ID_MESSAGE);
  }
}

/**
 * Forma JSON de Go: code, suggestedSupplier y notes llevan `omitempty` en Go,
 * así que cuando son NULL no aparecen en la respuesta.
 */
function presentItem(
  item: CatalogItem,
  canSeePrice = true,
): Record<string, unknown> {
  const out: Record<string, unknown> = {
    id: item.id,
    name: item.name,
    category: item.category,
    unit: item.unit,
    unitCost: canSeePrice ? item.unitCost : 0,
    priceIncludesTax: item.priceIncludesTax,
    taxes: item.taxes,
    taxPercentage: item.taxPercentage,
    unitCostBeforeTax: canSeePrice ? item.unitCostBeforeTax : 0,
    unitCostWithTax: canSeePrice ? item.unitCostWithTax : 0,
    kind: item.kind,
    // Precios de proveedor: solo con permiso de márgenes (igual que /catalog/:id/suppliers).
    offers: item.offers.map((o) => {
      if (canSeePrice) return o;
      const { unitPrice: _p, isBestPrice: _b, ...rest } = o;
      void _p;
      void _b;
      return rest;
    }),
    supplierCount: item.offers.length,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
  if (item.code !== null) out.code = item.code;
  if (item.suggestedSupplier !== null)
    out.suggestedSupplier = item.suggestedSupplier;
  if (item.notes !== null) out.notes = item.notes;
  if (item.groupId !== null) out.groupId = item.groupId;
  if (item.groupPath !== null) out.groupPath = item.groupPath;
  if (item.groupName !== null) out.groupName = item.groupName;
  if (item.subgroup !== null) out.subgroup = item.subgroup;
  if (item.brand !== null) out.brand = item.brand;
  if (item.color !== null) out.color = item.color;
  if (item.finish !== null) out.finish = item.finish;
  if (item.swatchHex !== null) out.swatchHex = item.swatchHex;
  if (canSeePrice && item.suggestedPrice !== null) {
    out.suggestedPrice = item.suggestedPrice;
    out.priceSource = item.priceSource;
  }
  if (canSeePrice && item.priceMin !== null) {
    out.priceMin = item.priceMin;
    out.priceMax = item.priceMax;
  }
  return out;
}

function toSaveInput(
  body: UpdateCatalogItemBodyInput,
): Omit<SaveCatalogItemInput, 'id'> {
  return {
    code: body.code ?? null,
    name: body.name,
    category: body.category,
    unit: body.unit,
    unitCost: body.unitCost,
    suggestedSupplier: body.suggestedSupplier ?? null,
    notes: body.notes ?? null,
    taxIds: body.taxIds,
    kind: body.kind,
    groupId: body.groupId,
    groupName: body.groupName,
    subgroup: body.subgroup,
    brand: body.brand,
    color: body.color,
    finish: body.finish,
    swatchHex: body.swatchHex,
    priceIncludesTax: body.priceIncludesTax ?? undefined,
  };
}

/** Rutas bajo /api/v1/catalog. El prefijo lo pone configureHttpApp. */
@Controller('catalog')
export class CatalogController {
  constructor(private readonly service: CatalogService) {}

  @RequirePermissions('catalog.view')
  @Get()
  async list(
    @CurrentAuth() auth: AuthContext,
    @Query(new ZodValidationPipe(ListCatalogQuery))
    query: ListCatalogQueryInput,
  ) {
    const items = await this.service.list(auth.tenantId, {
      category: query.category,
      search: query.search,
      kind: query.kind,
      groupId: query.groupId,
      supplierId: query.supplierId,
      availability: query.availability,
    });
    const canSeePrice = auth.hasPermission(PRICE_PERMISSION);
    return { data: items.map((i) => presentItem(i, canSeePrice)) };
  }

  @RequirePermissions('catalog.manage')
  @Post()
  async create(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(CreateCatalogItemBody))
    body: CreateCatalogItemBodyInput,
  ) {
    const item = await this.service.create(auth.tenantId, auth.userId, {
      ...toSaveInput(body),
      id: body.id,
    });
    return presentItem(item, auth.hasPermission(PRICE_PERMISSION));
  }

  /** Declarada antes de las rutas con :id. */
  @RequirePermissions('catalog.manage')
  @Post('seed')
  async seed(@CurrentAuth() auth: AuthContext) {
    const items = await this.service.seedDefaults(auth.tenantId, auth.userId);
    const canSeePrice = auth.hasPermission(PRICE_PERMISSION);
    return { data: items.map((i) => presentItem(i, canSeePrice)) };
  }

  @RequirePermissions('catalog.manage')
  @Put(':id')
  async update(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new CatalogIdPipe()) id: string,
    @Body(new ZodValidationPipe(UpdateCatalogItemBody))
    body: UpdateCatalogItemBodyInput,
  ) {
    const canSeePrice = auth.hasPermission(PRICE_PERMISSION);
    const input = toSaveInput(body);
    // Quien no ve el costo lo recibe en 0: al guardar se conserva el real.
    if (!canSeePrice) {
      const stored = await this.service.get(auth.tenantId, id);
      input.unitCost = stored.unitCost;
      input.priceIncludesTax = stored.priceIncludesTax;
    }
    const item = await this.service.update(auth.tenantId, id, input);
    return presentItem(item, canSeePrice);
  }

  @RequirePermissions('catalog.manage')
  @Delete(':id')
  @HttpCode(204)
  async remove(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new CatalogIdPipe()) id: string,
  ): Promise<void> {
    await this.service.delete(auth.tenantId, id);
  }
}
