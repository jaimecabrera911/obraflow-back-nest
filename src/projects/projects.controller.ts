import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { ProjectScopeGuard } from './project-scope.guard.js';
import { ZodValidationPipe } from '../common/validation/zod-validation.pipe.js';
import { CurrentAuth, RequirePermissions } from '../security/decorators.js';
import type { AuthContext } from '../security/auth-context.js';
import { ProjectsService } from './projects.service.js';
import {
  CreateDirectProjectBody,
  UuidParamPipe,
} from './projects.validation.js';

const TeamBody = z.object({ userIds: z.array(z.uuid('Cada userId debe ser un UUID válido')).max(200) }).strict();

const PaymentBody = z
  .object({
    amount: z.number({ error: 'El valor del abono debe ser numérico' }).positive('El abono debe ser mayor a 0').max(1e13),
    method: z.string().trim().min(1, 'El método de pago es obligatorio').max(120),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'La fecha debe tener formato AAAA-MM-DD').optional(),
  })
  .strict();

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
    return { items: await this.projects.listProjects(auth.tenantId, onlyMine) };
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
    return project;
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

  @RequirePermissions('projects.view')
  @Get(':id/payments')
  async payments(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new UuidParamPipe(PROJECT_ID_MESSAGE)) id: string,
  ) {
    return { items: await this.projects.listPayments(auth.tenantId, id) };
  }

  @RequirePermissions('costing.manage')
  @Post(':id/payments')
  addPayment(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new UuidParamPipe(PROJECT_ID_MESSAGE)) id: string,
    @Body(new ZodValidationPipe(PaymentBody)) body: z.infer<typeof PaymentBody>,
  ) {
    return this.projects.addPayment(auth.tenantId, id, auth.userId, body);
  }

  @RequirePermissions('costing.manage')
  @Delete(':id/payments/:paymentId')
  @HttpCode(204)
  async deletePayment(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new UuidParamPipe(PROJECT_ID_MESSAGE)) id: string,
    @Param('paymentId', new UuidParamPipe('El ID del abono debe ser un UUID válido')) paymentId: string,
  ): Promise<void> {
    await this.projects.deletePayment(auth.tenantId, id, paymentId);
  }
}
