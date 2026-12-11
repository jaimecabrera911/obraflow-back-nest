import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { ScheduleController } from './schedule.controller.js';
import { ScheduleRepository } from './schedule.repository.js';
import { ScheduleService } from './schedule.service.js';

/** Cronograma de obra (tareas, responsables, comentarios). Sin @Global; lo importa AppModule. */
@Module({
  imports: [DatabaseModule],
  controllers: [ScheduleController],
  providers: [ScheduleService, ScheduleRepository],
})
export class ScheduleModule {}
