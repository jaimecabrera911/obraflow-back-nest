import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { TreasuryController } from './treasury.controller.js';
import { TreasuryRepository } from './treasury.repository.js';
import { TreasuryService } from './treasury.service.js';

/** Tesorería: cuentas bancarias (empresa y proveedores) y medios de pago. */
@Module({
  imports: [DatabaseModule],
  controllers: [TreasuryController],
  providers: [TreasuryService, TreasuryRepository],
  exports: [TreasuryService],
})
export class TreasuryModule {}
