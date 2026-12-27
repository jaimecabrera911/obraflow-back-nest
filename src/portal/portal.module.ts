import { Module } from '@nestjs/common';
import { BudgetsRepository } from '../budgets/budgets.repository.js';
import { DatabaseModule } from '../database/database.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { PaymentsRepository } from '../payments/payments.repository.js';
import { PortalLinksController } from './portal-links.controller.js';
import { PortalPublicController } from './portal-public.controller.js';
import { PortalRepository } from './portal.repository.js';
import { PortalService } from './portal.service.js';

/** Portal público del cliente y sus enlaces. */
@Module({
  imports: [DatabaseModule, NotificationsModule],
  controllers: [PortalLinksController, PortalPublicController],
  providers: [PortalService, PortalRepository, BudgetsRepository, PaymentsRepository],
})
export class PortalModule {}
