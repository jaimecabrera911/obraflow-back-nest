import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { DesignsController } from './designs.controller.js';
import { DesignsRepository } from './designs.repository.js';
import { DesignsService } from './designs.service.js';

/** Proyectos de diseño y sus fotos. Sin @Global: los permisos van en cada ruta. */
@Module({
  imports: [DatabaseModule],
  controllers: [DesignsController],
  providers: [DesignsService, DesignsRepository],
})
export class DesignsModule {}
