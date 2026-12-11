import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module.js';
import { DealsController } from './deals.controller.js';
import { DealsRepository } from './deals.repository.js';
import { DealsService } from './deals.service.js';

/** Pipeline comercial y tratos (HU-018). No se exporta: ningún otro módulo inyecta sus servicios. */
@Module({
  imports: [DatabaseModule],
  controllers: [DealsController],
  providers: [DealsService, DealsRepository],
})
export class CrmDealsModule {}
