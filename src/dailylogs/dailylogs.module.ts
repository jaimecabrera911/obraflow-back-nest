import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { DailyLogsController } from './dailylogs.controller.js';
import { DailyLogsRepository } from './dailylogs.repository.js';
import { DailyLogsService } from './dailylogs.service.js';
import { PublicDailyLogsController } from './public-dailylogs.controller.js';

/** Bitácora diaria de obra (privada y pública). No exporta nada. */
@Module({
  imports: [DatabaseModule],
  controllers: [DailyLogsController, PublicDailyLogsController],
  providers: [DailyLogsRepository, DailyLogsService],
})
export class DailyLogsModule {}
