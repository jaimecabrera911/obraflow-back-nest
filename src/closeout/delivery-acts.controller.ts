import { Body, Controller, Get, Param, Post, Put, Req, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import type { Request, Response } from 'express';
import { validationError } from '../common/http/api-error.js';
import { parseUuid } from '../common/http/helpers.js';
import { ZodValidationPipe } from '../common/validation/zod-validation.pipe.js';
import { cleanFileName, createUploadInterceptor, type UploadedReceipt } from '../costing/expense-receipt.js';
import { ProjectScopeGuard } from '../projects/project-scope.guard.js';
import { clientIp } from '../ratelimit/client-key.js';
import type { AuthContext } from '../security/auth-context.js';
import { CurrentAuth, RequirePermissions } from '../security/decorators.js';
import { ACT_DOCUMENT_MAX_BYTES, detectActFileMime, exceedsActImageLimit } from './delivery-acts.files.js';
import { DraftBody, type DraftInput, EmitBody, type EmitInput } from './delivery-acts.schemas.js';
import { DeliveryActsService } from './delivery-acts.service.js';

const ActUploadInterceptor = createUploadInterceptor(ACT_DOCUMENT_MAX_BYTES);

const projectId = (raw: string) => parseUuid(raw, 'El ID del proyecto debe ser un UUID válido');

const fileError = (message: string) => validationError('Datos inválidos', [{ path: 'file', message }]);

/** Actas de entrega de la obra, parciales y final. */
@UseGuards(ProjectScopeGuard)
@Controller('crm/projects/:id/delivery-acts')
export class DeliveryActsController {
  constructor(private readonly service: DeliveryActsService) {}

  @RequirePermissions('projects.view')
  @Get()
  list(@CurrentAuth() auth: AuthContext, @Param('id') id: string) {
    return this.service.list(auth.tenantId, projectId(id), auth.hasPermission('projects.manage'));
  }

  @RequirePermissions('projects.manage')
  @Put('draft')
  saveDraft(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(DraftBody)) body: DraftInput,
  ) {
    return this.service.saveDraft(auth.tenantId, projectId(id), auth.userId, body);
  }

  @RequirePermissions('projects.manage')
  @Post('emit')
  emit(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(EmitBody)) body: EmitInput,
    @Req() req: Request,
  ) {
    return this.service.emit(auth.tenantId, projectId(id), auth.userId, body, {
      ip: clientIp(req).slice(0, 64),
      userAgent: String(req.headers['user-agent'] ?? '').slice(0, 500),
    });
  }

  /** multipart/form-data con el campo `file`: imágenes como en los gastos; PDF y Word hasta 15 MB. */
  @RequirePermissions('projects.manage')
  @Post('files')
  @UseInterceptors(ActUploadInterceptor)
  upload(@CurrentAuth() auth: AuthContext, @Param('id') id: string, @UploadedFile() file: UploadedReceipt | undefined) {
    if (!file) throw fileError('El archivo es obligatorio');
    if (file.size === 0) throw fileError('El archivo está vacío');
    const mime = detectActFileMime(file.buffer);
    if (!mime) throw fileError('Formato no válido; solo JPEG, PNG, WebP, PDF o DOCX');
    if (exceedsActImageLimit(mime, file.size)) throw fileError('La imagen no puede superar 2 MB');
    return this.service.uploadFile(auth.tenantId, projectId(id), auth.userId, {
      contentType: mime,
      data: file.buffer,
      name: cleanFileName(file.originalname, mime),
    });
  }

  @RequirePermissions('projects.view')
  @Get('files/:fileId')
  async download(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Param('fileId') fileId: string,
    @Res() res: Response,
  ): Promise<void> {
    const file = await this.service.file(
      auth.tenantId,
      projectId(id),
      parseUuid(fileId, 'El ID del archivo debe ser un UUID válido'),
    );
    res.set({
      'Content-Type': file.contentType,
      'Content-Length': String(file.data.length),
      'Cache-Control': 'private, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
      // PDF y Word pueden traer contenido activo: se descargan, nunca se muestran en el origen de la API.
      'Content-Disposition': `${file.contentType.startsWith('image/') ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
    });
    res.status(200).end(file.data);
  }
}
