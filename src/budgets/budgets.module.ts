import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { BudgetsController } from './budgets.controller.js';
import { BudgetsRepository } from './budgets.repository.js';
import { BudgetsService } from './budgets.service.js';

/** Presupuestos. Sin @Global: los permisos van en cada ruta. */
@Module({
  imports: [DatabaseModule],
  controllers: [BudgetsController],
  providers: [BudgetsService, BudgetsRepository],
})
export class BudgetsModule {}
