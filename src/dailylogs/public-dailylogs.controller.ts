import { Controller, Get, Param, Res } from '@nestjs/common';
import type { Response } from 'express';
import { Public } from '../security/decorators.js';
import { DailyLogsService } from './dailylogs.service.js';
import { UuidParamPipe } from './dailylogs.validation.js';
import { writePhotoFile } from './dailylogs.controller.js';

const PROJECT_ID_MESSAGE = 'El ID del proyecto debe ser un UUID válido';
const LOG_ID_MESSAGE = 'El ID de la bitácora debe ser un UUID válido';
const PHOTO_ID_MESSAGE = 'El ID de la foto debe ser un UUID válido';

/** Rutas públicas (portal del cliente), sin autenticación: `/api/v1/public/projects/:id/daily-logs`. */
@Controller('public/projects/:id/daily-logs')
export class PublicDailyLogsController {
  constructor(private readonly logs: DailyLogsService) {}

  @Public()
  @Get()
  async list(
    @Param('id', new UuidParamPipe(PROJECT_ID_MESSAGE)) projectId: string,
  ) {
    return { items: await this.logs.listPublic(projectId) };
  }

  @Public()
  @Get(':logId/photos/:photoId/file')
  async getPhotoFile(
    @Param('id', new UuidParamPipe(PROJECT_ID_MESSAGE)) projectId: string,
    @Param('logId', new UuidParamPipe(LOG_ID_MESSAGE)) logId: string,
    @Param('photoId', new UuidParamPipe(PHOTO_ID_MESSAGE)) photoId: string,
    @Res() res: Response,
  ): Promise<void> {
    const file = await this.logs.getPublicPhotoFile(projectId, logId, photoId);
    writePhotoFile(res, file);
  }
}
