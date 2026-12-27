import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { ZodValidationPipe } from '../common/validation/zod-validation.pipe.js';
import { ProjectScopeGuard } from '../projects/project-scope.guard.js';
import { UuidParamPipe } from '../projects/projects.validation.js';
import type { AuthContext } from '../security/auth-context.js';
import { CurrentAuth, RequirePermissions } from '../security/decorators.js';
import { CommentsService } from './comments.service.js';

// El tope real (10 000) se valida tras sanear; este solo evita cargas absurdas.
const CommentBody = z.object({ body: z.string().max(40_000) }).strict();
type CommentBodyInput = z.infer<typeof CommentBody>;

/**
 * Leer y comentar exige poder ver la tarjeta (crm.deals.view / schedule.view / costing.view); editar o eliminar,
 * ser el autor. Las tareas van bajo `tasks` para no chocar con `schedule/:taskId/comments` (JSON legado).
 */
@Controller()
export class CommentsController {
  constructor(private readonly service: CommentsService) {}

  @RequirePermissions('crm.deals.view')
  @Get('crm/deals/:dealId/comments')
  listDeal(@CurrentAuth() auth: AuthContext, @Param('dealId', new UuidParamPipe('El ID del trato debe ser un UUID válido')) dealId: string) {
    return this.service.list(auth, { column: 'deal_id', id: dealId });
  }

  @RequirePermissions('crm.deals.view')
  @Post('crm/deals/:dealId/comments')
  createDeal(
    @CurrentAuth() auth: AuthContext,
    @Param('dealId', new UuidParamPipe('El ID del trato debe ser un UUID válido')) dealId: string,
    @Body(new ZodValidationPipe(CommentBody)) b: CommentBodyInput,
  ) {
    return this.service.create(auth, { column: 'deal_id', id: dealId }, b.body);
  }

  @UseGuards(ProjectScopeGuard)
  @RequirePermissions('schedule.view')
  @Get('crm/projects/:projectId/tasks/:taskId/comments')
  listTask(
    @CurrentAuth() auth: AuthContext,
    @Param('projectId', new UuidParamPipe('El ID del proyecto debe ser un UUID válido')) projectId: string,
    @Param('taskId', new UuidParamPipe('El ID de la tarea debe ser un UUID válido')) taskId: string,
  ) {
    return this.service.list(auth, { column: 'task_id', id: taskId, projectId });
  }

  @UseGuards(ProjectScopeGuard)
  @RequirePermissions('schedule.view')
  @Post('crm/projects/:projectId/tasks/:taskId/comments')
  createTask(
    @CurrentAuth() auth: AuthContext,
    @Param('projectId', new UuidParamPipe('El ID del proyecto debe ser un UUID válido')) projectId: string,
    @Param('taskId', new UuidParamPipe('El ID de la tarea debe ser un UUID válido')) taskId: string,
    @Body(new ZodValidationPipe(CommentBody)) b: CommentBodyInput,
  ) {
    return this.service.create(auth, { column: 'task_id', id: taskId, projectId }, b.body);
  }

  @UseGuards(ProjectScopeGuard)
  @RequirePermissions('costing.view')
  @Get('crm/projects/:projectId/expenses/:expenseId/comments')
  listExpense(
    @CurrentAuth() auth: AuthContext,
    @Param('projectId', new UuidParamPipe('El ID del proyecto debe ser un UUID válido')) projectId: string,
    @Param('expenseId', new UuidParamPipe('El ID del gasto debe ser un UUID válido')) expenseId: string,
  ) {
    return this.service.list(auth, { column: 'expense_id', id: expenseId, projectId });
  }

  @UseGuards(ProjectScopeGuard)
  @RequirePermissions('costing.view')
  @Post('crm/projects/:projectId/expenses/:expenseId/comments')
  createExpense(
    @CurrentAuth() auth: AuthContext,
    @Param('projectId', new UuidParamPipe('El ID del proyecto debe ser un UUID válido')) projectId: string,
    @Param('expenseId', new UuidParamPipe('El ID del gasto debe ser un UUID válido')) expenseId: string,
    @Body(new ZodValidationPipe(CommentBody)) b: CommentBodyInput,
  ) {
    return this.service.create(auth, { column: 'expense_id', id: expenseId, projectId }, b.body);
  }

  @RequirePermissions()
  @Patch('comments/:id')
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new UuidParamPipe('El ID del comentario debe ser un UUID válido')) id: string,
    @Body(new ZodValidationPipe(CommentBody)) b: CommentBodyInput,
  ) {
    return this.service.update(auth, id, b.body);
  }

  @RequirePermissions()
  @Delete('comments/:id')
  @HttpCode(204)
  async remove(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new UuidParamPipe('El ID del comentario debe ser un UUID válido')) id: string,
  ): Promise<void> {
    await this.service.remove(auth, id);
  }
}
