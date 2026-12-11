import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module.js';
import { ActivitiesController } from './activities.controller.js';
import { ActivitiesRepository } from './activities.repository.js';
import { ActivitiesService } from './activities.service.js';

/** Actividades y bitácora comercial del CRM. Sin exports: ningún otro módulo inyecta sus piezas. */
@Module({
  imports: [DatabaseModule],
  controllers: [ActivitiesController],
  providers: [ActivitiesRepository, ActivitiesService],
})
export class CrmActivitiesModule {}
