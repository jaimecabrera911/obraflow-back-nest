import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { DailyLogsController } from './dailylogs.controller.js';
import { DailyLogsRepository } from './dailylogs.repository.js';
import { DailyLogsService } from './dailylogs.service.js';

/** Bitácora diaria de obra (privada; el portal del cliente la lee desde PortalModule). No exporta nada. */
@Module({
  imports: [DatabaseModule],
  controllers: [DailyLogsController],
  providers: [DailyLogsRepository, DailyLogsService],
})
export class DailyLogsModule {}
