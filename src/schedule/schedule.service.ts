import { Injectable } from '@nestjs/common';
import { ApiError, validationError } from '../common/http/api-error.js';
import { parseUuid } from '../common/http/helpers.js';
import { ScheduleRepository } from './schedule.repository.js';
import type {
  CommentInput,
  MoveInput,
  PatchInput,
  SaveInput,
} from './schedule.schemas.js';
import type { Task } from './schedule.types.js';
import {
  VALID_STATUSES,
  hasAnyPatchField,
  statusForProgress,
  normalizeAssignee,
  normalizeDescription,
  validateCommentBody,
  validateDate,
  validateFullInput,
} from './schedule.validation.js';

const TASK_NOT_FOUND = () =>
  new ApiError(404, 'NOT_FOUND', 'La tarea no existe');

/** Reglas del cronograma, sin HTTP. Los errores son ApiError con los mismos códigos y mensajes que Go. */
@Injectable()
export class ScheduleService {
  constructor(private readonly repo: ScheduleRepository) {}

  list(tenantId: string, projectId: string): Promise<Task[]> {
    return this.repo.list(tenantId, projectId);
  }

  async create(
    tenantId: string,
    projectId: string,
    input: SaveInput,
  ): Promise<Task> {
    const title = input.title.trim();
    const startDate = input.startDate.trim();
    const endDate = input.endDate.trim();
    const status = input.status.trim();

    // Como en Go: se valida el UUID del padre pero se guarda el valor recortado.
    let parentId = input.parentId;
    if (input.parentId != null) {
      const id = input.parentId.trim();
      parseUuid(id, 'El ID del padre debe ser un UUID válido');
      parentId = id;
    }

    const normalized: SaveInput = {
      ...input,
      parentId,
      title,
      startDate,
      endDate,
      status,
      assigneeId: normalizeAssignee(input.assigneeId),
      description: normalizeDescription(input.description),
    };
    validateFullInput(normalized);
    normalized.status = statusForProgress(normalized.progressPct, normalized.status);
    return this.repo.create(tenantId, projectId, normalized);
  }

  async update(
    tenantId: string,
    projectId: string,
    taskId: string,
    input: PatchInput,
  ): Promise<Task> {
    if (!hasAnyPatchField(input)) {
      throw validationError('Datos inválidos', [
        { path: '', message: 'Debe enviar al menos un campo editable' },
      ]);
    }
    if (input.title === null) {
      throw validationError('Datos inválidos', [
        { path: 'title', message: 'El título no puede ser nulo' },
      ]);
    }
    if (input.startDate === null) {
      throw validationError('Datos inválidos', [
        { path: 'startDate', message: 'La fecha inicial no puede ser nula' },
      ]);
    }
    if (input.endDate === null) {
      throw validationError('Datos inválidos', [
        { path: 'endDate', message: 'La fecha final no puede ser nula' },
      ]);
    }
    if (input.progressPct === null) {
      throw validationError('Datos inválidos', [
        { path: 'progressPct', message: 'El progreso no puede ser nulo' },
      ]);
    }
    if (input.status === null) {
      throw validationError('Datos inválidos', [
        { path: 'status', message: 'El estado no puede ser nulo' },
      ]);
    }

    const patch: PatchInput = { ...input };
    if (typeof input.title === 'string') {
      const title = input.title.trim();
      if (title === '') {
        throw validationError('Datos inválidos', [
          { path: 'title', message: 'El título es obligatorio' },
        ]);
      }
      patch.title = title;
    }
    if (typeof input.startDate === 'string') {
      const startDate = input.startDate.trim();
      validateDate(startDate, 'startDate');
      patch.startDate = startDate;
    }
    if (typeof input.endDate === 'string') {
      const endDate = input.endDate.trim();
      validateDate(endDate, 'endDate');
      patch.endDate = endDate;
    }
    if (
      typeof input.progressPct === 'number' &&
      (input.progressPct < 0 || input.progressPct > 100)
    ) {
      throw validationError('Datos inválidos', [
        { path: 'progressPct', message: 'Debe estar entre 0 y 100' },
      ]);
    }
    // En PATCH el estado no se recorta (como en Go).
    if (typeof input.status === 'string' && !VALID_STATUSES.has(input.status)) {
      throw validationError('Datos inválidos', [
        { path: 'status', message: 'Estado no válido' },
      ]);
    }
    if (
      typeof patch.startDate === 'string' &&
      typeof patch.endDate === 'string' &&
      patch.startDate > patch.endDate
    ) {
      throw validationError('Datos inválidos', [
        {
          path: 'endDate',
          message: 'La fecha final debe ser mayor o igual a la inicial',
        },
      ]);
    }

    patch.assigneeId = normalizeAssignee(input.assigneeId);
    patch.description = normalizeDescription(input.description);

    const updated = await this.repo.update(tenantId, projectId, taskId, patch);
    if (!updated) throw TASK_NOT_FOUND();
    return updated;
  }

  async delete(
    tenantId: string,
    projectId: string,
    taskId: string,
  ): Promise<void> {
    const deleted = await this.repo.delete(tenantId, projectId, taskId);
    if (!deleted) throw TASK_NOT_FOUND();
  }

  /** authorId viene del token, no del cuerpo de la petición. */
  async addComment(
    tenantId: string,
    projectId: string,
    taskId: string,
    authorId: string,
    input: CommentInput,
  ): Promise<Task> {
    const body = validateCommentBody(input.body);
    const task = await this.repo.addComment(
      tenantId,
      projectId,
      taskId,
      authorId,
      body,
    );
    if (!task) throw TASK_NOT_FOUND();
    return task;
  }

  async move(
    tenantId: string,
    projectId: string,
    taskId: string,
    input: MoveInput,
  ): Promise<Task[]> {
    const status = input.status.trim();
    if (status === '') {
      throw validationError('Datos inválidos', [
        { path: 'status', message: 'El estado es obligatorio' },
      ]);
    }
    if (!VALID_STATUSES.has(status)) {
      throw validationError('Datos inválidos', [
        { path: 'status', message: 'Estado no válido' },
      ]);
    }
    const beforeId =
      input.beforeId != null
        ? parseUuid(
            input.beforeId,
            'El ID de la tarjeta de referencia debe ser un UUID válido',
          )
        : null;

    const items = await this.repo.move(
      tenantId,
      projectId,
      taskId,
      beforeId,
      status,
    );
    if (!items) throw TASK_NOT_FOUND();
    return items;
  }
}
