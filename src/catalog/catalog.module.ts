import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { CatalogController } from './catalog.controller.js';
import { CatalogRepository } from './catalog.repository.js';
import { CatalogService } from './catalog.service.js';
import { GroupsController } from './groups/groups.controller.js';
import { GroupsRepository } from './groups/groups.repository.js';
import { GroupsService } from './groups/groups.service.js';

/** Catálogo de insumos. No exporta nada: ningún otro módulo lo inyecta todavía. */
@Module({
  imports: [DatabaseModule],
  controllers: [CatalogController, GroupsController],
  providers: [
    CatalogService,
    CatalogRepository,
    GroupsService,
    GroupsRepository,
  ],
})
export class CatalogModule {}
