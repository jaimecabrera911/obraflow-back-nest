import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { DealConversionController } from './deal-conversion.controller.js';
import { ProjectsController } from './projects.controller.js';
import { ProjectsRepository } from './projects.repository.js';
import { ProjectsService } from './projects.service.js';

/** Proyectos (obras) y conversión de trato ganado a obra. No exporta nada: ningún otro módulo lo inyecta. */
@Module({
  imports: [DatabaseModule, NotificationsModule],
  controllers: [ProjectsController, DealConversionController],
  providers: [ProjectsRepository, ProjectsService],
})
export class ProjectsModule {}
