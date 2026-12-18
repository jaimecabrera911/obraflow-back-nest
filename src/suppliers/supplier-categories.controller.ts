import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
} from '@nestjs/common';
import { parseUuid } from '../common/http/helpers.js';
import { ZodValidationPipe } from '../common/validation/zod-validation.pipe.js';
import { AuthContext } from '../security/auth-context.js';
import { CurrentAuth, RequirePermissions } from '../security/decorators.js';
import {
  SaveSupplierCategoryBody,
  type SaveSupplierCategoryBodyInput,
} from './supplier-categories.schemas.js';
import { SupplierCategoriesService } from './supplier-categories.service.js';

const parseId = (raw: string) =>
  parseUuid(raw, 'El ID de la categoría debe ser un UUID válido');
const toInput = (b: SaveSupplierCategoryBodyInput) => ({
  name: b.name,
  isActive: b.isActive ?? true,
});

/** Rutas bajo /api/v1/supplier-categories. Reutiliza los permisos de proveedores. */
@Controller('supplier-categories')
export class SupplierCategoriesController {
  constructor(private readonly service: SupplierCategoriesService) {}

  @RequirePermissions('suppliers.view')
  @Get()
  async list(@CurrentAuth() auth: AuthContext) {
    return { data: await this.service.list(auth.tenantId) };
  }

  @RequirePermissions('suppliers.manage')
  @Post()
  create(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(SaveSupplierCategoryBody))
    body: SaveSupplierCategoryBodyInput,
  ) {
    return this.service.create(auth.tenantId, toInput(body));
  }

  @RequirePermissions('suppliers.manage')
  @Put(':id')
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(SaveSupplierCategoryBody))
    body: SaveSupplierCategoryBodyInput,
  ) {
    return this.service.update(auth.tenantId, parseId(id), toInput(body));
  }

  @RequirePermissions('suppliers.manage')
  @Delete(':id')
  @HttpCode(204)
  async remove(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
  ): Promise<void> {
    await this.service.delete(auth.tenantId, parseId(id));
  }
}
