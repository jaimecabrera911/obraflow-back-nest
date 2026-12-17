import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { TimeclockController } from './timeclock.controller.js';
import { TimeclockRepository } from './timeclock.repository.js';
import { TimeclockService } from './timeclock.service.js';
import { TimeclockSweeper } from './timeclock.sweeper.js';

/** Reloj de horas: marcas de entrada/salida por obra, aprobación y costo de mano de obra. */
@Module({
  imports: [DatabaseModule],
  controllers: [TimeclockController],
  providers: [TimeclockService, TimeclockRepository, TimeclockSweeper],
})
export class TimeclockModule {}
