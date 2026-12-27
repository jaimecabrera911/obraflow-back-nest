import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { DocumentsModule } from '../documents/documents.module.js';
import { TreasuryModule } from '../treasury/treasury.module.js';
import { BanksController } from './banks.controller.js';
import { BanksRepository } from './banks.repository.js';
import { BanksService } from './banks.service.js';
import { LegacyProjectPaymentsController } from './payments-legacy.controller.js';
import { PaymentsController } from './payments.controller.js';
import { PaymentsRepository } from './payments.repository.js';
import { PaymentsService } from './payments.service.js';

/** Módulo de Cobros: cuentas por cobrar de obras, hitos, abonos y catálogo de bancos. */
@Module({
  imports: [DatabaseModule, DocumentsModule, TreasuryModule],
  controllers: [PaymentsController, LegacyProjectPaymentsController, BanksController],
  providers: [PaymentsRepository, PaymentsService, BanksRepository, BanksService],
  exports: [PaymentsService],
})
export class PaymentsModule {}
