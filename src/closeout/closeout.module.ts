import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { PaymentsRepository } from '../payments/payments.repository.js';
import { TimeclockRepository } from '../timeclock/timeclock.repository.js';
import { DeliveryActsController } from './delivery-acts.controller.js';
import { DeliveryActsRepository } from './delivery-acts.repository.js';
import { DeliveryActsService } from './delivery-acts.service.js';
import { CloseoutController } from './closeout.controller.js';
import { CloseoutRepository } from './closeout.repository.js';
import { CloseoutService } from './closeout.service.js';

@Module({
  imports: [DatabaseModule],
  controllers: [CloseoutController, DeliveryActsController],
  providers: [CloseoutService, CloseoutRepository, PaymentsRepository, TimeclockRepository, DeliveryActsService, DeliveryActsRepository],
})
export class CloseoutModule {}
