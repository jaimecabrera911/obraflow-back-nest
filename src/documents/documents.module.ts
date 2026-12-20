import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { DocumentsController } from './documents.controller.js';
import { DocumentsRepository } from './documents.repository.js';
import { DocumentsService } from './documents.service.js';
import { PdfRendererService } from './pdf-renderer.service.js';
import { TemplateEngineService } from './template-engine.service.js';

/** PDFs de propuesta, estado de cuenta y ficha de espacio. Los permisos van en cada ruta. */
@Module({
  imports: [DatabaseModule],
  controllers: [DocumentsController],
  providers: [DocumentsService, DocumentsRepository, TemplateEngineService, PdfRendererService],
  exports: [DocumentsService],
})
export class DocumentsModule {}
