import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { CommentsController } from './comments.controller.js';
import { CommentsRepository } from './comments.repository.js';
import { CommentsService } from './comments.service.js';

/** Comentarios con editor enriquecido sobre tratos del CRM y tareas/subtareas del cronograma. */
@Module({
  imports: [DatabaseModule],
  controllers: [CommentsController],
  providers: [CommentsService, CommentsRepository],
})
export class CommentsModule {}
