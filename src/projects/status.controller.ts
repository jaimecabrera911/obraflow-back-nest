import { Body, Controller, Get, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { ZodValidationPipe } from '../common/validation/zod-validation.pipe.js';
import type { AuthContext } from '../security/auth-context.js';
import { cleanCommentHtml, hasVisibleText, MAX_COMMENT_HTML } from '../comments/comments.logic.js';
import { CurrentAuth, RequirePermissions } from '../security/decorators.js';
import { forViewer } from '../security/margin-redaction.js';
import { PROJECT_STATUSES } from './lifecycle.js';
import { ProjectScopeGuard } from './project-scope.guard.js';
import { redactProject } from './projects.redaction.js';
import { ProjectsService } from './projects.service.js';
import { UuidParamPipe } from './projects.validation.js';
import { ProjectStatusService } from './status.service.js';

export const ChangeStatusBody = z.object({
  status: z.enum(PROJECT_STATUSES, { error: 'Estado de obra inválido' }),
  // Texto plano o HTML del editor enriquecido; el HTML se limpia con las mismas reglas de los comentarios.
  note: z
    .string()
    .trim()
    .max(MAX_COMMENT_HTML, 'Las observaciones son demasiado largas')
    .transform((note) => (note.startsWith('<') ? cleanCommentHtml(note) : note))
    .refine(
      (note) => (note.startsWith('<') ? hasVisibleText(note) : note !== ''),
      'Indica el hito o documento que respalda el cambio',
    ),
});

const projectIdPipe = new UuidParamPipe('El ID del proyecto debe ser un UUID válido');

@UseGuards(ProjectScopeGuard)
@Controller('crm/projects/:id')
export class ProjectStatusController {
  constructor(
    private readonly statuses: ProjectStatusService,
    private readonly projects: ProjectsService,
  ) {}

  @RequirePermissions('projects.manage')
  @Post('status')
  @HttpCode(200)
  async change(
    @CurrentAuth() auth: AuthContext,
    @Param('id', projectIdPipe) id: string,
    @Body(new ZodValidationPipe(ChangeStatusBody)) body: z.infer<typeof ChangeStatusBody>,
  ) {
    await this.statuses.change(auth.tenantId, id, body.status, body.note, auth.userId);
    return forViewer(auth, await this.projects.getProject(auth.tenantId, id), redactProject);
  }

  @RequirePermissions('projects.view')
  @Get('status-history')
  history(@CurrentAuth() auth: AuthContext, @Param('id', projectIdPipe) id: string) {
    return this.statuses.history(auth.tenantId, id);
  }
}
