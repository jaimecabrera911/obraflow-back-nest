import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { TreasuryModule } from '../treasury/treasury.module.js';
import {
  CatalogSuppliersController,
  SuppliersController,
} from './suppliers.controller.js';
import { SupplierCategoriesController } from './supplier-categories.controller.js';
import { SupplierCategoriesRepository } from './supplier-categories.repository.js';
import { SupplierCategoriesService } from './supplier-categories.service.js';
import { SuppliersRepository } from './suppliers.repository.js';
import { SuppliersService } from './suppliers.service.js';

/** Directorio de proveedores y ofertas por insumo del catálogo. */
@Module({
  imports: [DatabaseModule, TreasuryModule],
  controllers: [
    SuppliersController,
    CatalogSuppliersController,
    SupplierCategoriesController,
  ],
  providers: [
    SuppliersService,
    SuppliersRepository,
    SupplierCategoriesService,
    SupplierCategoriesRepository,
  ],
})
export class SuppliersModule {}
