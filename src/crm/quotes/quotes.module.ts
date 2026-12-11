import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module.js';
import { QuotesController } from './quotes.controller.js';
import { QuotesRepository } from './quotes.repository.js';
import { QuotesService } from './quotes.service.js';

/** Cotizaciones del CRM. Sin exports: ningún otro módulo inyecta sus piezas. */
@Module({
  imports: [DatabaseModule],
  controllers: [QuotesController],
  providers: [QuotesRepository, QuotesService],
})
export class CrmQuotesModule {}
