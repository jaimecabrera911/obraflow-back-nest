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
import { ProgressOpenGuard } from '../projects/project-open.js';
import { ProjectScopeGuard } from '../projects/project-scope.guard.js';
import { CurrentAuth, RequireAnyPermissions, RequirePermissions } from '../security/decorators.js';
import { ApiError } from '../common/http/api-error.js';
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

/** El estado enviado junto al avance se descarta: el servidor lo deriva del porcentaje. */
function allowedPatch(auth: AuthContext, body: PatchInput): PatchInput {
  if (auth.hasPermission('schedule.manage')) return body;
  const extra = Object.keys(body).filter((key) => key !== 'progressPct' && key !== 'status');
  if (body.progressPct === undefined || extra.length > 0) {
    throw new ApiError(403, 'FORBIDDEN', 'Solo puedes actualizar el avance de la tarea');
  }
  return { progressPct: body.progressPct };
}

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

  /** Con solo schedule.progress (residente de obra) se puede reportar avance y nada más. */
  @RequireAnyPermissions('schedule.manage', 'schedule.progress')
  @UseGuards(ProgressOpenGuard)
  @Patch(':taskId')
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('projectId', new UuidParamPipe(PROJECT_ID_MESSAGE))
    projectId: string,
    @Param('taskId', new UuidParamPipe(TASK_ID_MESSAGE)) taskId: string,
    @Body(new StrictJsonBodyPipe(PatchInputSchema)) body: PatchInput,
  ) {
    return this.service.update(auth.tenantId, projectId, taskId, allowedPatch(auth, body));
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
