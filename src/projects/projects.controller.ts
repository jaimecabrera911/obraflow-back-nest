import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { ZodValidationPipe } from '../common/validation/zod-validation.pipe.js';
import { CurrentAuth, RequirePermissions } from '../security/decorators.js';
import type { AuthContext } from '../security/auth-context.js';
import { ProjectsService } from './projects.service.js';
import {
  CreateDirectProjectBody,
  UuidParamPipe,
} from './projects.validation.js';

const PROJECT_ID_MESSAGE = 'El ID del proyecto debe ser un UUID válido';

/** Rutas `/api/v1/crm/projects` (las estáticas van antes que las paramétricas). */
@Controller('crm/projects')
export class ProjectsController {
  constructor(private readonly projects: ProjectsService) {}

  @RequirePermissions('projects.view')
  @Get()
  async list(@CurrentAuth() auth: AuthContext) {
    return { items: await this.projects.listProjects(auth.tenantId) };
  }

  @RequirePermissions('projects.create')
  @Post()
  create(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(CreateDirectProjectBody))
    body: CreateDirectProjectBody,
  ) {
    return this.projects.createDirectProject(auth.tenantId, body);
  }

  @RequirePermissions('projects.view')
  @Get(':id')
  get(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new UuidParamPipe(PROJECT_ID_MESSAGE)) id: string,
  ) {
    return this.projects.getProject(auth.tenantId, id);
  }

  @RequirePermissions('projects.view')
  @Get(':id/budget')
  getBudget(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new UuidParamPipe(PROJECT_ID_MESSAGE)) id: string,
  ) {
    return this.projects.getProjectBudget(auth.tenantId, id);
  }
}
