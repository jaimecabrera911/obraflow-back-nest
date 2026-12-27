import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { BudgetTemplatesController } from './budget-templates.controller.js';
import { BudgetTemplatesRepository } from './budget-templates.repository.js';
import { BudgetsController } from './budgets.controller.js';
import { BudgetsRepository } from './budgets.repository.js';
import { BudgetsService } from './budgets.service.js';

/** Presupuestos. Sin @Global: los permisos van en cada ruta. */
@Module({
  imports: [DatabaseModule],
  controllers: [BudgetsController, BudgetTemplatesController],
  providers: [BudgetsService, BudgetsRepository, BudgetTemplatesRepository],
})
export class BudgetsModule {}
