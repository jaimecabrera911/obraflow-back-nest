import { NotificationsService } from '../notifications/notifications.service.js';
import { Injectable } from '@nestjs/common';
import { ApiError, validationError } from '../common/http/api-error.js';
import type { ValidationIssue } from '../common/http/api-error.js';
import {
  CreateDirectProjectBody,
  UpdateProjectBody,
  ConvertDealBody,
  parseRfc3339,
  runeCount,
} from './projects.validation.js';
import { ProjectsRepository } from './projects.repository.js';
import type {
  ConvertDealInput,
  ConvertedProjectResponse,
  CreateDirectProjectInput,
  UpdateProjectInput,
  ProjectBudgetResponse,
  ProjectResponse,
} from './projects.types.js';

const PROJECT_CODE_REGEX = /^[A-Za-z0-9._-]+$/;

@Injectable()
export class ProjectsService {
  constructor(
    private readonly repo: ProjectsRepository,
    private readonly notifications: NotificationsService,
  ) {}

  listProjects(tenantId: string, onlyUserId?: string): Promise<ProjectResponse[]> {
    return this.repo.listProjects(tenantId, onlyUserId);
  }

  listTeam(tenantId: string, projectId: string) {
    return this.repo.listTeam(tenantId, projectId);
  }

  async setTeam(tenantId: string, projectId: string, userIds: string[]) {
    const project = await this.getProject(tenantId, projectId); // 404 si la obra no es de este tenant
    const added = await this.repo.replaceTeam(tenantId, projectId, [...new Set(userIds)]);
    await this.notifications.notifyUsers(tenantId, added, {
      type: 'project_assigned',
      title: 'Nueva obra asignada',
      body: `Te asignaron a la obra ${project.name}.`,
      entityType: 'project',
      entityId: projectId,
    });
    return this.repo.listTeam(tenantId, projectId);
  }

  /** Quien crea una obra queda asignado a ella; si no, un usuario sin projects.view_all la perdería de vista. */
  addMember(tenantId: string, projectId: string, userId: string) {
    return this.repo.addMember(tenantId, projectId, userId);
  }

  async createDirectProject(
    tenantId: string,
    body: CreateDirectProjectBody,
  ): Promise<ProjectResponse> {
    const name = body.name.trim();
    const address = body.address.trim();
    const clientName = body.clientName.trim();

    const length = runeCount(name);
    if (length < 2 || length > 150) {
      throw validationError('Datos inválidos', [
        {
          path: 'name',
          message: 'El nombre del proyecto debe tener entre 2 y 150 caracteres',
        },
      ]);
    }

    // La obra solo nace de la aprobación del cliente, sin excepciones por rol.
    const budgetId = body.budgetId?.trim() ?? '';
    if (budgetId === '') {
      throw validationError('Datos inválidos', [
        {
          path: 'budgetId',
          message: 'La obra solo se puede crear a partir de un presupuesto aprobado por el cliente',
        },
      ]);
    }
    const dealId = body.dealId?.trim() ? body.dealId.trim() : null;
    const assignedUserId = body.assignedUserId?.trim()
      ? body.assignedUserId.trim()
      : null;

    let estimatedEndDate: Date | null = null;
    const rawEndDate = body.estimatedEndDate?.trim() ?? '';
    if (rawEndDate !== '') {
      estimatedEndDate = parseRfc3339(rawEndDate);
      if (!estimatedEndDate) {
        throw validationError('Datos inválidos', [
          {
            path: 'estimatedEndDate',
            message: 'La fecha estimada debe ser ISO 8601 válida',
          },
        ]);
      }
    }

    const initialSpaces = Array.isArray(body.initialSpaces)
      ? body.initialSpaces.map((s) => s.trim()).filter(Boolean)
      : [];

    const input: CreateDirectProjectInput = {
      name,
      address,
      clientName,
      dealId,
      budgetId,
      code: body.code ?? null,
      status: body.status ?? null,
      currency: body.currency ?? null,
      initialBudget: body.initialBudget ?? null,
      clientPhone: body.clientPhone.trim(),
      department: body.department.trim(),
      city: body.city.trim(),
      projectType: body.projectType.trim(),
      assignedUserId,
      estimatedEndDate,
      notes: body.notes.trim(),
      initialSpaces,
    };
    return this.repo.createDirectProject(tenantId, input);
  }

  async getProject(tenantId: string, id: string): Promise<ProjectResponse> {
    const found = await this.repo.findProjectById(id, tenantId);
    if (!found) throw new ApiError(404, 'NOT_FOUND', 'El proyecto no existe');
    return found.project;
  }

  async updateProject(
    tenantId: string,
    id: string,
    body: UpdateProjectBody,
  ): Promise<ProjectResponse> {
    if (body.status !== undefined && body.status !== (await this.getProject(tenantId, id)).status) {
      throw new ApiError(
        409,
        'STATUS_CHANGE_NOT_ALLOWED',
        'El estado de la obra se cambia desde "Cambiar estado", indicando el documento que lo respalda.',
      );
    }
    const input: UpdateProjectInput = {
      ...(body.clientId !== undefined ? { clientId: body.clientId } : {}),
      ...(body.name !== undefined ? { name: body.name } : {}),
      ...(body.address !== undefined ? { address: body.address } : {}),
      ...(body.clientName !== undefined ? { clientName: body.clientName } : {}),
      ...(body.clientPhone !== undefined ? { clientPhone: body.clientPhone } : {}),
      ...(body.department !== undefined ? { department: body.department } : {}),
      ...(body.city !== undefined ? { city: body.city } : {}),
      ...(body.projectType !== undefined ? { projectType: body.projectType } : {}),
      ...(body.assignedUserId !== undefined ? { assignedUserId: body.assignedUserId } : {}),
      ...(body.initialBudget !== undefined ? { initialBudget: body.initialBudget } : {}),
      ...(body.notes !== undefined ? { notes: body.notes } : {}),
    };

    if (body.estimatedEndDate !== undefined) {
      const raw = body.estimatedEndDate?.trim() ?? '';
      if (raw === '') {
        input.estimatedEndDate = null;
      } else {
        const parsed = parseRfc3339(raw);
        if (!parsed) {
          throw validationError('Datos inválidos', [
            {
              path: 'estimatedEndDate',
              message: 'La fecha estimada debe ser ISO 8601 válida',
            },
          ]);
        }
        input.estimatedEndDate = parsed;
      }
    }

    if (input.initialBudget !== undefined) {
      await this.assertInitialBudgetChangeAllowed(tenantId, id, input.initialBudget);
    }
    const updated = await this.repo.updateProject(tenantId, id, input);
    if (!updated) throw new ApiError(404, 'NOT_FOUND', 'El proyecto no existe');
    return updated;
  }

  /** RN-004: con presupuesto aprobado el valor base no se edita (reenviar el mismo valor sí se admite). */
  private async assertInitialBudgetChangeAllowed(
    tenantId: string,
    id: string,
    initialBudget: number,
  ): Promise<void> {
    const project = await this.getProject(tenantId, id);
    if (Number(project.initialBudget) === Number(initialBudget)) return;
    if (await this.repo.hasApprovedBudget(tenantId, id)) {
      throw new ApiError(
        409,
        'BUDGET_LOCKED',
        'El presupuesto de la obra está aprobado; su valor solo cambia con una orden de cambio',
      );
    }
  }

  async deleteProject(tenantId: string, id: string): Promise<void> {
    await this.repo.deleteProject(tenantId, id);
  }

  async getProjectBudget(
    tenantId: string,
    id: string,
  ): Promise<ProjectBudgetResponse> {
    const found = await this.repo.findProjectById(id, tenantId);
    if (!found) throw new ApiError(404, 'NOT_FOUND', 'El proyecto no existe');
    const { project } = found;
    return {
      projectId: project.id,
      code: project.code,
      currency: project.currency,
      initialBudget: project.initialBudget,
      budgetItems: found.budgetItems,
    };
  }

  async convertDealToProject(
    tenantId: string,
    dealId: string,
    body: ConvertDealBody,
  ): Promise<ConvertedProjectResponse> {
    const input = validateConvertInput(body);

    const deal = await this.repo.findDealForTenant(dealId, tenantId);
    if (!deal) throw new ApiError(404, 'NOT_FOUND', 'El trato no existe');
    if (deal.projectId !== null) {
      throw new ApiError(
        409,
        'DEAL_ALREADY_CONVERTED',
        'El trato ya fue convertido a un proyecto',
      );
    }

    const approved = await this.repo.findApprovedQuote(dealId, tenantId);
    if (!approved) {
      throw new ApiError(
        400,
        'NO_APPROVED_QUOTE',
        'El trato no tiene una cotización aprobada',
      );
    }

    const { project } = await this.repo.createProjectFromDeal(
      tenantId,
      dealId,
      {
        branchId: deal.branchId,
        clientId: deal.clientId,
        code: input.projectCode,
        name: input.projectName ?? deal.title,
        status: 'approved',
        currency: approved.currency,
        initialBudget: approved.total,
        startDate: input.startDate,
        estimatedEndDate: input.estimatedEndDate,
      },
      approved.items,
    );

    return {
      project,
      deal: { id: deal.id, stage: 'won', projectId: project.id },
    };
  }
}

/**
 * Validaciones de la conversión que el Go hace en el handler (antes del servicio).
 * Acumula todos los issues y responde 400 "Datos inválidos" con el mismo orden.
 */
function validateConvertInput(body: ConvertDealBody): ConvertDealInput {
  const issues: ValidationIssue[] = [];

  const projectCode = body.projectCode.trim().toUpperCase();
  const codeLength = runeCount(projectCode);
  if (
    codeLength < 3 ||
    codeLength > 30 ||
    !PROJECT_CODE_REGEX.test(projectCode)
  ) {
    issues.push({
      path: 'projectCode',
      message:
        'El código del proyecto debe tener entre 3 y 30 caracteres válidos',
    });
  }

  let projectName: string | null = null;
  if (body.projectName != null) {
    const trimmed = body.projectName.trim();
    const length = runeCount(trimmed);
    if (length < 2 || length > 150) {
      issues.push({
        path: 'projectName',
        message: 'El nombre del proyecto debe tener entre 2 y 150 caracteres',
      });
    } else {
      projectName = trimmed;
    }
  }

  let startDate: Date | null = null;
  if (body.startDate != null) {
    startDate = parseRfc3339(body.startDate);
    if (!startDate) {
      issues.push({
        path: 'startDate',
        message: 'La fecha de inicio debe ser ISO 8601 UTC',
      });
    }
  }

  let estimatedEndDate: Date | null = null;
  if (body.estimatedEndDate != null) {
    estimatedEndDate = parseRfc3339(body.estimatedEndDate);
    if (!estimatedEndDate) {
      issues.push({
        path: 'estimatedEndDate',
        message: 'La fecha de término debe ser ISO 8601 UTC',
      });
    }
  }

  if (
    startDate &&
    estimatedEndDate &&
    estimatedEndDate.getTime() <= startDate.getTime()
  ) {
    issues.push({
      path: 'estimatedEndDate',
      message: 'La fecha de término debe ser posterior a la de inicio',
    });
  }

  if (issues.length > 0) throw validationError('Datos inválidos', issues);

  return {
    projectCode,
    projectName,
    startDate,
    estimatedEndDate,
  };
}
