import { Injectable } from '@nestjs/common';
import { ApiError } from '../common/http/api-error.js';
import { DailyLogsRepository } from './dailylogs.repository.js';
import {
  VALID_WEATHER,
  isValidCalendarDate,
  type SaveDailyLogBody,
} from './dailylogs.validation.js';
import type {
  DailyLogResponse,
  NormalizedDailyLogInput,
  PhotoFile,
  PhotoResponse,
} from './dailylogs.types.js';

const VALIDATION = (message: string) =>
  new ApiError(400, 'VALIDATION_ERROR', message);

/** Equivale a normalizeDailyLogInput de Go: el primer error gana, sin details. */
export function normalizeDailyLogInput(
  body: SaveDailyLogBody,
): NormalizedDailyLogInput {
  let date = body.date.trim();
  const downtimeReason = body.downtimeReason.trim();
  const notes = body.notes.trim();
  let authorName = body.authorName.trim();
  let authorRole = body.authorRole.trim();

  if (date === '') date = new Date().toISOString().slice(0, 10);
  if (!isValidCalendarDate(date))
    throw VALIDATION('La fecha de la bitácora no es válida');
  if (!(VALID_WEATHER as readonly string[]).includes(body.weather)) {
    throw VALIDATION('La condición climática no es válida');
  }
  if (body.officialsCount < 0 || body.helpersCount < 0) {
    throw VALIDATION('El conteo de personal no puede ser negativo');
  }
  if (body.downtimeHours < 0)
    throw VALIDATION('Las horas de paro no pueden ser negativas');
  if (notes === '')
    throw VALIDATION('Las notas de la jornada son obligatorias');
  if (authorName === '') authorName = 'Usuario';
  if (authorRole === '') authorRole = 'Obra';

  // Solo la lluvia tiene paro: en cualquier otro clima se borra.
  const rainy = body.weather === 'rainy';
  return {
    date,
    weather: body.weather,
    officialsCount: body.officialsCount,
    helpersCount: body.helpersCount,
    downtimeHours: rainy ? body.downtimeHours : 0,
    downtimeReason: rainy ? downtimeReason : '',
    notes,
    visibleToClient: body.visibleToClient ?? null,
    authorName,
    authorRole,
  };
}

const NOT_FOUND_LOG = () =>
  new ApiError(404, 'NOT_FOUND', 'Entrada de bitácora no encontrada');
const NOT_FOUND_PROJECT = () =>
  new ApiError(404, 'NOT_FOUND', 'Proyecto no encontrado');
const NOT_FOUND_PHOTO = () =>
  new ApiError(404, 'NOT_FOUND', 'La foto no existe');

@Injectable()
export class DailyLogsService {
  constructor(private readonly repo: DailyLogsRepository) {}

  private async assertNotActEntry(tenantId: string, projectId: string, logId: string): Promise<void> {
    if (await this.repo.isActEntry(tenantId, projectId, logId))
      throw new ApiError(
        409,
        'DAILY_LOG_LOCKED',
        'Esta entrada la generó un acta de entrega; no se puede editar ni eliminar.',
      );
  }

  async list(tenantId: string, projectId: string): Promise<DailyLogResponse[]> {
    if (!(await this.repo.projectExists(tenantId, projectId)))
      throw NOT_FOUND_PROJECT();
    return this.repo.list(tenantId, projectId);
  }

  async create(
    tenantId: string,
    projectId: string,
    userId: string,
    body: SaveDailyLogBody,
  ): Promise<DailyLogResponse> {
    // Go comprueba el proyecto antes de validar el cuerpo: el 404 gana al 400.
    if (!(await this.repo.projectExists(tenantId, projectId)))
      throw NOT_FOUND_PROJECT();
    const input = normalizeDailyLogInput(body);
    return this.repo.create(tenantId, projectId, userId, input);
  }

  async update(
    tenantId: string,
    projectId: string,
    logId: string,
    body: SaveDailyLogBody,
  ): Promise<DailyLogResponse> {
    const input = normalizeDailyLogInput(body);
    await this.assertNotActEntry(tenantId, projectId, logId);
    const updated = await this.repo.update(tenantId, projectId, logId, input);
    if (!updated) throw NOT_FOUND_LOG();
    return updated;
  }

  async delete(
    tenantId: string,
    projectId: string,
    logId: string,
  ): Promise<void> {
    await this.assertNotActEntry(tenantId, projectId, logId);
    if (!(await this.repo.delete(tenantId, projectId, logId)))
      throw NOT_FOUND_LOG();
  }

  async uploadPhoto(
    tenantId: string,
    projectId: string,
    logId: string,
    contentType: string,
    caption: string,
    data: Buffer,
  ): Promise<PhotoResponse> {
    if (!(await this.repo.logExists(tenantId, projectId, logId)))
      throw NOT_FOUND_LOG();
    await this.assertNotActEntry(tenantId, projectId, logId);
    return this.repo.createPhoto(
      tenantId,
      projectId,
      logId,
      caption.trim(),
      contentType,
      data,
    );
  }

  async getPhotoFile(
    tenantId: string,
    projectId: string,
    logId: string,
    photoId: string,
  ): Promise<PhotoFile> {
    const file = await this.repo.findPhotoFile(
      tenantId,
      projectId,
      logId,
      photoId,
    );
    if (!file) throw NOT_FOUND_PHOTO();
    return file;
  }
}
