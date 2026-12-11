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
function presentItem(item: CatalogItem): Record<string, unknown> {
  const out: Record<string, unknown> = {
    id: item.id,
    name: item.name,
    category: item.category,
    unit: item.unit,
    unitCost: item.unitCost,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
  if (item.code !== null) out.code = item.code;
  if (item.suggestedSupplier !== null)
    out.suggestedSupplier = item.suggestedSupplier;
  if (item.notes !== null) out.notes = item.notes;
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
  };
}

/** Rutas bajo /api/v1/catalog. El prefijo lo pone configureHttpApp. */
@Controller('catalog')
export class CatalogController {
  constructor(private readonly service: CatalogService) {}

  @RequirePermissions('crm.quotes.view')
  @Get()
  async list(
    @CurrentAuth() auth: AuthContext,
    @Query(new ZodValidationPipe(ListCatalogQuery))
    query: ListCatalogQueryInput,
  ) {
    const items = await this.service.list(auth.tenantId, {
      category: query.category,
      search: query.search,
    });
    return { data: items.map(presentItem) };
  }

  @RequirePermissions('crm.quotes.manage')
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
    return presentItem(item);
  }

  /** Declarada antes de las rutas con :id. */
  @RequirePermissions('crm.quotes.manage')
  @Post('seed')
  async seed(@CurrentAuth() auth: AuthContext) {
    const items = await this.service.seedDefaults(auth.tenantId, auth.userId);
    return { data: items.map(presentItem) };
  }

  @RequirePermissions('crm.quotes.manage')
  @Put(':id')
  async update(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new CatalogIdPipe()) id: string,
    @Body(new ZodValidationPipe(UpdateCatalogItemBody))
    body: UpdateCatalogItemBodyInput,
  ) {
    const item = await this.service.update(
      auth.tenantId,
      id,
      toSaveInput(body),
    );
    return presentItem(item);
  }

  @RequirePermissions('crm.quotes.manage')
  @Delete(':id')
  @HttpCode(204)
  async remove(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new CatalogIdPipe()) id: string,
  ): Promise<void> {
    await this.service.delete(auth.tenantId, id);
  }
}
