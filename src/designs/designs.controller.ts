import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
  Res,
  StreamableFile,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import type { Response } from 'express';
import { ApiError, validationError } from '../common/http/api-error.js';
import { parseUuid } from '../common/http/helpers.js';
import { ZodValidationPipe } from '../common/validation/zod-validation.pipe.js';
import { AuthContext } from '../security/auth-context.js';
import { CurrentAuth, RequirePermissions } from '../security/decorators.js';
import {
  ALLOWED_DESIGN_PHOTO_MIME,
  DesignPhotoUploadInterceptor,
  MAX_DESIGN_PHOTO_BYTES,
  sniffDesignFileMime,
  type UploadedPhoto,
} from './design-photo-upload.js';
import {
  DESIGN_ID_MESSAGE,
  DesignCreatePipes,
  DesignUpdatePipes,
  applyPipes,
  ListDesignsQuery,
  type ListDesignsQueryInput,
  PHOTO_ID_MESSAGE,
  type SaveDesignInput,
  UuidParamPipe,
} from './designs.dto.js';
import type { DesignPhoto, DesignProject } from './designs.repository.js';
import { DesignsService } from './designs.service.js';
import { canViewMargins, forViewer } from '../security/margin-redaction.js';
import { redactDesign, restoreDesignCosts } from './designs.redaction.js';

@Controller('designs')
export class DesignsController {
  constructor(private readonly service: DesignsService) {}

  @RequirePermissions('designs.view')
  @Get()
  async list(
    @CurrentAuth() auth: AuthContext,
    @Query(new ZodValidationPipe(ListDesignsQuery))
    query: ListDesignsQueryInput,
  ): Promise<{ data: DesignProject[] }> {
    const data = await this.service.list(auth.tenantId, query);
    return { data: canViewMargins(auth) ? data : data.map(redactDesign) };
  }

  @RequirePermissions('designs.manage')
  @Post()
  async create(
    @CurrentAuth() auth: AuthContext,
    @Body(...DesignCreatePipes) body: SaveDesignInput,
  ): Promise<DesignProject> {
    const design = await this.service.create(auth.tenantId, auth.userId, body);
    return forViewer(auth, design, redactDesign);
  }

  @RequirePermissions('designs.view')
  @Get(':id')
  async get(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new UuidParamPipe(DESIGN_ID_MESSAGE)) id: string,
  ): Promise<DesignProject> {
    return forViewer(auth, await this.service.get(auth.tenantId, id), redactDesign);
  }

  @RequirePermissions('designs.manage')
  @Put(':id')
  async update(
    @CurrentAuth() auth: AuthContext,
    @Param('id') rawId: string,
    @Body() rawBody: unknown,
  ): Promise<DesignProject> {
    // El id se valida antes que el body, como en Go.
    const id = parseUuid(rawId, DESIGN_ID_MESSAGE);
    let body = applyPipes<SaveDesignInput>(DesignUpdatePipes, rawBody);
    if (!canViewMargins(auth))
      body = restoreDesignCosts(await this.service.get(auth.tenantId, id), body);
    return forViewer(auth, await this.service.update(auth.tenantId, id, body), redactDesign);
  }

  @RequirePermissions('designs.manage')
  @Delete(':id')
  @HttpCode(204)
  async delete(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new UuidParamPipe(DESIGN_ID_MESSAGE)) id: string,
  ): Promise<void> {
    await this.service.delete(auth.tenantId, id);
  }

  /** multipart/form-data con el campo "file": imagen (JPEG/PNG/WebP, máx. 2 MiB) o PDF, Excel, Word, video, GLB (máx. 25 MiB). */
  @RequirePermissions('designs.manage')
  @Post(':id/photos')
  @UseInterceptors(DesignPhotoUploadInterceptor)
  uploadPhoto(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new UuidParamPipe(DESIGN_ID_MESSAGE)) designId: string,
    @Headers('content-type') contentType: string | undefined,
    @UploadedFiles() files: UploadedPhoto[] | undefined,
  ): Promise<DesignPhoto> {
    if (!contentType?.toLowerCase().startsWith('multipart/form-data'))
      throw photoIssue('Solicitud multipart inválida');
    const file = files?.find((f) => f.fieldname === 'file');
    if (!file) throw photoIssue('La imagen es obligatoria');
    if (file.buffer.length === 0) throw photoIssue('La imagen está vacía');
    const mime = sniffDesignFileMime(file.buffer, file.originalname);
    if (!(ALLOWED_DESIGN_PHOTO_MIME as readonly string[]).includes(mime))
      throw photoIssue(
        'Formato no válido; permitidos: imágenes, PDF, Excel, Word, video y GLB',
      );
    if (mime.startsWith('image/') && file.buffer.length > MAX_DESIGN_PHOTO_BYTES)
      throw photoIssue('La imagen no puede superar 2 MB');
    return this.service.uploadPhoto(
      auth.tenantId,
      auth.userId,
      designId,
      mime,
      file.buffer,
    );
  }

  @RequirePermissions('designs.view')
  @Get(':id/photos/:photoId/file')
  async getPhotoFile(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new UuidParamPipe(DESIGN_ID_MESSAGE)) designId: string,
    @Param('photoId', new UuidParamPipe(PHOTO_ID_MESSAGE)) photoId: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const file = await this.service.getPhotoFile(
      auth.tenantId,
      designId,
      photoId,
    );
    const inline =
      file.contentType.startsWith('image/') ||
      file.contentType.startsWith('video/') ||
      file.contentType === 'application/pdf' ||
      file.contentType === 'model/gltf-binary';
    res.set({
      ...(inline ? {} : { 'Content-Disposition': 'attachment' }),
      'Content-Type': file.contentType,
      'Content-Length': String(file.data.length),
      'Cache-Control': 'private, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
    });
    return new StreamableFile(file.data, { type: file.contentType });
  }

  @RequirePermissions('designs.manage')
  @Delete(':id/photos/:photoId')
  @HttpCode(204)
  async deletePhoto(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new UuidParamPipe(DESIGN_ID_MESSAGE)) designId: string,
    @Param('photoId', new UuidParamPipe(PHOTO_ID_MESSAGE)) photoId: string,
  ): Promise<void> {
    await this.service.deletePhoto(auth.tenantId, designId, photoId);
  }
}

function photoIssue(message: string): ApiError {
  return validationError('Datos inválidos', [{ path: 'file', message }]);
}
