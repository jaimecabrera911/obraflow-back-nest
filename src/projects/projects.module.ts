import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { PaymentsRepository } from '../payments/payments.repository.js';
import { ProjectStatusController } from './status.controller.js';
import { ProjectStatusRepository } from './status.repository.js';
import { ProjectStatusService } from './status.service.js';
import { DealConversionController } from './deal-conversion.controller.js';
import { ProjectsController } from './projects.controller.js';
import { ProjectsRepository } from './projects.repository.js';
import { ProjectsService } from './projects.service.js';

/** Proyectos (obras) y conversión de trato ganado a obra. No exporta nada: ningún otro módulo lo inyecta. */
@Module({
  imports: [DatabaseModule, NotificationsModule],
  controllers: [ProjectsController, ProjectStatusController, DealConversionController],
  providers: [ProjectsRepository, ProjectsService, ProjectStatusRepository, ProjectStatusService, PaymentsRepository],
})
export class ProjectsModule {}
