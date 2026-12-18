import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { TaxesController } from './taxes.controller.js';
import { TaxesRepository } from './taxes.repository.js';
import { TaxesService } from './taxes.service.js';

/** Impuestos de Colombia por tenant, asociables a insumos del catálogo. */
@Module({
  imports: [DatabaseModule],
  controllers: [TaxesController],
  providers: [TaxesService, TaxesRepository],
})
export class TaxesModule {}
