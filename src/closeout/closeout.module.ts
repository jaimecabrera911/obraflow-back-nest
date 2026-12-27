import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { PaymentsRepository } from '../payments/payments.repository.js';
import { CloseoutController } from './closeout.controller.js';
import { CloseoutRepository } from './closeout.repository.js';
import { CloseoutService } from './closeout.service.js';

@Module({
  imports: [DatabaseModule],
  controllers: [CloseoutController],
  providers: [CloseoutService, CloseoutRepository, PaymentsRepository],
})
export class CloseoutModule {}
