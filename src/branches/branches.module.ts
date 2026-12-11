import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { BranchesController } from './branches.controller.js';
import { BranchesRepository } from './branches.repository.js';
import { BranchesService } from './branches.service.js';

/** Sucursales (HU-016). No exporta nada: ningún otro módulo inyecta sus providers todavía. */
@Module({
  imports: [DatabaseModule],
  controllers: [BranchesController],
  providers: [BranchesService, BranchesRepository],
})
export class BranchesModule {}
