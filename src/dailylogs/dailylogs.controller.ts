import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Res,
  UploadedFile,
  UseInterceptors,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { ZodValidationPipe } from '../common/validation/zod-validation.pipe.js';
import type { AuthContext } from '../security/auth-context.js';
import { DailyLogOpenGuard, NotLiquidatedGuard } from '../projects/project-open.js';
import { ProjectScopeGuard } from '../projects/project-scope.guard.js';
import { CurrentAuth, RequirePermissions } from '../security/decorators.js';
import { DailyLogPhotoInterceptor } from './dailylogs.photo-upload.interceptor.js';
import { DailyLogsService } from './dailylogs.service.js';
import type { PhotoFile } from './dailylogs.types.js';
import {
  SaveDailyLogBody,
  UuidParamPipe,
  validatePhotoFile,
} from './dailylogs.validation.js';

const PROJECT_ID_MESSAGE = 'El ID del proyecto debe ser un UUID válido';
const LOG_ID_MESSAGE = 'El ID de la bitácora debe ser un UUID válido';
const PHOTO_ID_MESSAGE = 'El ID de la foto debe ser un UUID válido';

/** Escribe la foto como el writePhotoFile de Go (cabeceras y cuerpo tal cual). */
export function writePhotoFile(res: Response, file: PhotoFile): void {
  res.status(200);
  res.set({
    'Content-Type': file.contentType,
    'Content-Length': String(file.data.length),
    'Cache-Control': 'private, max-age=3600',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(file.data);
}

/** Rutas privadas de bitácora: `/api/v1/crm/projects/:id/daily-logs`. */
@UseGuards(ProjectScopeGuard)
@Controller('crm/projects/:id/daily-logs')
export class DailyLogsController {
  constructor(private readonly logs: DailyLogsService) {}

  @RequirePermissions('dailylogs.view')
  @Get()
  async list(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new UuidParamPipe(PROJECT_ID_MESSAGE)) projectId: string,
  ) {
    return { items: await this.logs.list(auth.tenantId, projectId) };
  }

  @RequirePermissions('dailylogs.view')
  @UseGuards(DailyLogOpenGuard)
  @Post()
  create(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new UuidParamPipe(PROJECT_ID_MESSAGE)) projectId: string,
    @Body(new ZodValidationPipe(SaveDailyLogBody)) body: SaveDailyLogBody,
  ) {
    return this.logs.create(auth.tenantId, projectId, auth.userId, body);
  }

  @RequirePermissions('dailylogs.view')
  @UseGuards(NotLiquidatedGuard)
  @Put(':logId')
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new UuidParamPipe(PROJECT_ID_MESSAGE)) projectId: string,
    @Param('logId', new UuidParamPipe(LOG_ID_MESSAGE)) logId: string,
    @Body(new ZodValidationPipe(SaveDailyLogBody)) body: SaveDailyLogBody,
  ) {
    return this.logs.update(auth.tenantId, projectId, logId, body);
  }

  @RequirePermissions('dailylogs.manage')
  @UseGuards(NotLiquidatedGuard)
  @Delete(':logId')
  @HttpCode(204)
  async delete(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new UuidParamPipe(PROJECT_ID_MESSAGE)) projectId: string,
    @Param('logId', new UuidParamPipe(LOG_ID_MESSAGE)) logId: string,
  ): Promise<void> {
    await this.logs.delete(auth.tenantId, projectId, logId);
  }

  /** multipart/form-data con el campo `file` (JPEG, PNG o WebP, máx. 2 MiB) y `caption` opcional. */
  @RequirePermissions('dailylogs.view')
  @UseInterceptors(DailyLogPhotoInterceptor)
  @UseGuards(DailyLogOpenGuard)
  @Post(':logId/photos')
  async uploadPhoto(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new UuidParamPipe(PROJECT_ID_MESSAGE)) projectId: string,
    @Param('logId', new UuidParamPipe(LOG_ID_MESSAGE)) logId: string,
    @UploadedFile() file: { buffer: Buffer } | undefined,
    @Body() form: Record<string, unknown> | undefined,
  ) {
    const { data, mime } = validatePhotoFile(file);
    const caption = typeof form?.caption === 'string' ? form.caption : '';
    return this.logs.uploadPhoto(
      auth.tenantId,
      projectId,
      logId,
      mime,
      caption,
      data,
    );
  }

  @RequirePermissions('dailylogs.view')
  @Get(':logId/photos/:photoId/file')
  async getPhotoFile(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new UuidParamPipe(PROJECT_ID_MESSAGE)) projectId: string,
    @Param('logId', new UuidParamPipe(LOG_ID_MESSAGE)) logId: string,
    @Param('photoId', new UuidParamPipe(PHOTO_ID_MESSAGE)) photoId: string,
    @Res() res: Response,
  ): Promise<void> {
    const file = await this.logs.getPhotoFile(
      auth.tenantId,
      projectId,
      logId,
      photoId,
    );
    writePhotoFile(res, file);
  }
}
