import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { TreasuryModule } from '../treasury/treasury.module.js';
import { CostingController } from './costing.controller.js';
import { CostingRepository } from './costing.repository.js';
import { CostingService } from './costing.service.js';

@Module({
  imports: [DatabaseModule, NotificationsModule, TreasuryModule],
  controllers: [CostingController],
  providers: [CostingService, CostingRepository],
})
export class CostingModule {}
