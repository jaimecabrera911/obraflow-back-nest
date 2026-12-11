import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { RolesController } from './roles.controller.js';
import { RolesRepository } from './roles.repository.js';
import { RolesService } from './roles.service.js';

/** Catálogo de permisos y roles del tenant. Sin exports: nadie más lo inyecta. */
@Module({
  imports: [DatabaseModule],
  controllers: [RolesController],
  providers: [RolesService, RolesRepository],
})
export class RolesModule {}
