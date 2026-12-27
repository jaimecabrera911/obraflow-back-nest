import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import { ProjectScopeGuard } from './project-scope.guard.js';
import { ZodValidationPipe } from '../common/validation/zod-validation.pipe.js';
import { CurrentAuth, RequirePermissions } from '../security/decorators.js';
import type { AuthContext } from '../security/auth-context.js';
import { ProjectsService } from './projects.service.js';
import { canViewMargins, forViewer } from '../security/margin-redaction.js';
import { redactProject, redactProjectBudget } from './projects.redaction.js';
import {
  CreateDirectProjectBody,
  UpdateProjectBody,
  UuidParamPipe,
} from './projects.validation.js';

const TeamBody = z.object({ userIds: z.array(z.uuid('Cada userId debe ser un UUID válido')).max(200) }).strict();

const PROJECT_ID_MESSAGE = 'El ID del proyecto debe ser un UUID válido';

/** Rutas `/api/v1/crm/projects` (las estáticas van antes que las paramétricas). */
@UseGuards(ProjectScopeGuard)
@Controller('crm/projects')
export class ProjectsController {
  constructor(private readonly projects: ProjectsService) {}

  @RequirePermissions('projects.view')
  @Get()
  async list(@CurrentAuth() auth: AuthContext) {
    const onlyMine = auth.hasPermission('projects.view_all') ? undefined : auth.userId;
    const items = await this.projects.listProjects(auth.tenantId, onlyMine);
    return { items: canViewMargins(auth) ? items : items.map(redactProject) };
  }

  @RequirePermissions('projects.create')
  @Post()
  async create(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(CreateDirectProjectBody))
    body: CreateDirectProjectBody,
  ) {
    const project = await this.projects.createDirectProject(auth.tenantId, body);
    await this.projects.addMember(auth.tenantId, project.id, auth.userId);
    if (project.assignedUserId && project.assignedUserId !== auth.userId) {
      await this.projects.addMember(
        auth.tenantId,
        project.id,
        project.assignedUserId,
      );
    }
    return forViewer(auth, project, redactProject);
  }

  @RequirePermissions('projects.view')
  @Get(':id')
  async get(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new UuidParamPipe(PROJECT_ID_MESSAGE)) id: string,
  ) {
    return forViewer(auth, await this.projects.getProject(auth.tenantId, id), redactProject);
  }

  @RequirePermissions('projects.manage')
  @Patch(':id')
  async update(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new UuidParamPipe(PROJECT_ID_MESSAGE)) id: string,
    @Body(new ZodValidationPipe(UpdateProjectBody)) body: UpdateProjectBody,
  ) {
    // RN-001: quien no ve el valor de la obra tampoco lo cambia (la app reenvía el 0 redactado).
    const changes = canViewMargins(auth) ? body : { ...body, initialBudget: undefined };
    const project = await this.projects.updateProject(auth.tenantId, id, changes);
    if (body.assignedUserId) {
      await this.projects.addMember(auth.tenantId, project.id, body.assignedUserId);
    }
    return forViewer(auth, project, redactProject);
  }

  @RequirePermissions('projects.manage')
  @Delete(':id')
  @HttpCode(204)
  async remove(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new UuidParamPipe(PROJECT_ID_MESSAGE)) id: string,
  ): Promise<void> {
    await this.projects.deleteProject(auth.tenantId, id);
  }

  @RequirePermissions('projects.view')
  @Get(':id/budget')
  async getBudget(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new UuidParamPipe(PROJECT_ID_MESSAGE)) id: string,
  ) {
    const budget = await this.projects.getProjectBudget(auth.tenantId, id);
    return forViewer(auth, budget, redactProjectBudget);
  }

  @RequirePermissions('projects.view')
  @Get(':id/team')
  async team(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new UuidParamPipe(PROJECT_ID_MESSAGE)) id: string,
  ) {
    return { items: await this.projects.listTeam(auth.tenantId, id) };
  }

  @RequirePermissions('projects.manage')
  @Put(':id/team')
  async setTeam(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new UuidParamPipe(PROJECT_ID_MESSAGE)) id: string,
    @Body(new ZodValidationPipe(TeamBody)) body: z.infer<typeof TeamBody>,
  ) {
    return { items: await this.projects.setTeam(auth.tenantId, id, body.userIds) };
  }

}
