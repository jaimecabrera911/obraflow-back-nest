import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ProjectScopeGuard } from '../projects/project-scope.guard.js';
import { CurrentAuth, RequirePermissions } from '../security/decorators.js';
import type { AuthContext } from '../security/auth-context.js';
import { StrictJsonBodyPipe, UuidParamPipe } from './decode.pipes.js';
import { ScheduleService } from './schedule.service.js';
import {
  CommentInputSchema,
  MoveInputSchema,
  PatchInputSchema,
  SaveInputSchema,
} from './schedule.schemas.js';
import type {
  CommentInput,
  MoveInput,
  PatchInput,
  SaveInput,
} from './schedule.schemas.js';

const PROJECT_ID_MESSAGE = 'El ID del proyecto debe ser un UUID válido';
const TASK_ID_MESSAGE = 'El ID de la tarea debe ser un UUID válido';

/**
 * Rutas del cronograma (prefijo api/v1 lo aplica main.ts). Ninguna es pública.
 * Las rutas estáticas van antes que las paramétricas; aquí no hay colisión (`/move` y `/comments` son sufijos fijos).
 */
@UseGuards(ProjectScopeGuard)
@Controller('crm/projects/:projectId/schedule')
export class ScheduleController {
  constructor(private readonly service: ScheduleService) {}

  @RequirePermissions('schedule.view')
  @Get()
  async list(
    @CurrentAuth() auth: AuthContext,
    @Param('projectId', new UuidParamPipe(PROJECT_ID_MESSAGE))
    projectId: string,
  ) {
    const items = await this.service.list(auth.tenantId, projectId);
    return { projectId, items };
  }

  @RequirePermissions('schedule.manage')
  @Post()
  create(
    @CurrentAuth() auth: AuthContext,
    @Param('projectId', new UuidParamPipe(PROJECT_ID_MESSAGE))
    projectId: string,
    @Body(new StrictJsonBodyPipe(SaveInputSchema)) body: SaveInput,
  ) {
    return this.service.create(auth.tenantId, projectId, body);
  }

  @RequirePermissions('schedule.manage')
  @Patch(':taskId')
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('projectId', new UuidParamPipe(PROJECT_ID_MESSAGE))
    projectId: string,
    @Param('taskId', new UuidParamPipe(TASK_ID_MESSAGE)) taskId: string,
    @Body(new StrictJsonBodyPipe(PatchInputSchema)) body: PatchInput,
  ) {
    return this.service.update(auth.tenantId, projectId, taskId, body);
  }

  @RequirePermissions('schedule.manage')
  @Patch(':taskId/move')
  async move(
    @CurrentAuth() auth: AuthContext,
    @Param('projectId', new UuidParamPipe(PROJECT_ID_MESSAGE))
    projectId: string,
    @Param('taskId', new UuidParamPipe(TASK_ID_MESSAGE)) taskId: string,
    @Body(new StrictJsonBodyPipe(MoveInputSchema)) body: MoveInput,
  ) {
    const items = await this.service.move(
      auth.tenantId,
      projectId,
      taskId,
      body,
    );
    return { projectId, items };
  }

  @RequirePermissions('schedule.manage')
  @Delete(':taskId')
  @HttpCode(204)
  async delete(
    @CurrentAuth() auth: AuthContext,
    @Param('projectId', new UuidParamPipe(PROJECT_ID_MESSAGE))
    projectId: string,
    @Param('taskId', new UuidParamPipe(TASK_ID_MESSAGE)) taskId: string,
  ): Promise<void> {
    await this.service.delete(auth.tenantId, projectId, taskId);
  }

  /** Comentar requiere solo lectura del proyecto: los residentes de obra también comentan. */
  @RequirePermissions('schedule.view')
  @Post(':taskId/comments')
  addComment(
    @CurrentAuth() auth: AuthContext,
    @Param('projectId', new UuidParamPipe(PROJECT_ID_MESSAGE))
    projectId: string,
    @Param('taskId', new UuidParamPipe(TASK_ID_MESSAGE)) taskId: string,
    @Body(new StrictJsonBodyPipe(CommentInputSchema)) body: CommentInput,
  ) {
    return this.service.addComment(
      auth.tenantId,
      projectId,
      taskId,
      auth.userId,
      body,
    );
  }
}
