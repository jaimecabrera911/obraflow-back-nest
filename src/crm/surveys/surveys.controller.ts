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
  Res,
  StreamableFile,
  UploadedFile,
  UseFilters,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { validationError } from '../../common/http/api-error.js';
import { parseUuid } from '../../common/http/helpers.js';
import { ZodValidationPipe } from '../../common/validation/zod-validation.pipe.js';
import { AuthContext } from '../../security/auth-context.js';
import { CurrentAuth, RequirePermissions } from '../../security/decorators.js';
import { UuidParamPipe } from '../shared/validation.js';
import {
  SURVEY_PHOTO_UPLOAD_LIMIT_BYTES,
  UpsertSurveySchema,
  validateSurveyPhotoUpload,
} from './surveys.schemas.js';
import type { UpsertSurveyBody, UploadedPhotoFile } from './surveys.schemas.js';
import { SurveyPhotoUploadFilter } from './surveys.upload-filter.js';
import { SurveysService } from './surveys.service.js';
import type {
  SurveyPhotoResponse,
  TechnicalSurveyResponse,
} from './surveys.types.js';

const DEAL_ID_MESSAGE = 'El ID del trato debe ser un UUID válido';
const PHOTO_ID_MESSAGE = 'El ID de la fotografía debe ser un UUID válido';

/** Levantamiento técnico y fotografías de un trato. Solo HTTP: las reglas están en SurveysService. */
@Controller('crm/deals/:dealId/survey')
export class SurveysController {
  constructor(private readonly service: SurveysService) {}

  @RequirePermissions('crm.surveys.view')
  @Get()
  get(
    @CurrentAuth() auth: AuthContext,
    @Param('dealId', new UuidParamPipe(DEAL_ID_MESSAGE)) dealId: string,
  ): Promise<TechnicalSurveyResponse> {
    return this.service.getSurvey(auth.tenantId, dealId);
  }

  // Con cuerpo, el ID se valida dentro del handler para que gane sobre el error del cuerpo (orden de Go).
  @RequirePermissions('crm.surveys.manage')
  @Put()
  upsert(
    @CurrentAuth() auth: AuthContext,
    @Param('dealId') rawDealId: string,
    @Body() rawBody: unknown,
  ): Promise<TechnicalSurveyResponse> {
    const dealId = parseUuid(rawDealId, DEAL_ID_MESSAGE);
    const body = new ZodValidationPipe(UpsertSurveySchema).transform(
      rawBody,
    ) as UpsertSurveyBody;
    return this.service.upsertSurvey(auth.tenantId, auth.userId, dealId, body);
  }

  @RequirePermissions('crm.surveys.manage')
  @Post('photos')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: SURVEY_PHOTO_UPLOAD_LIMIT_BYTES },
    }),
  )
  @UseFilters(SurveyPhotoUploadFilter)
  async uploadPhoto(
    @CurrentAuth() auth: AuthContext,
    @Param('dealId', new UuidParamPipe(DEAL_ID_MESSAGE)) dealId: string,
    @Headers('content-type') contentType: string | undefined,
    @Body() fields: unknown,
    @UploadedFile() file: UploadedPhotoFile | undefined,
  ): Promise<SurveyPhotoResponse> {
    // Go: ParseMultipartForm rechaza cualquier otro Content-Type con este mensaje.
    const mediaType = (contentType ?? '').split(';')[0].trim().toLowerCase();
    if (mediaType !== 'multipart/form-data') {
      throw validationError('Datos inválidos', [
        { path: 'file', message: 'Solicitud multipart inválida' },
      ]);
    }

    const upload = validateSurveyPhotoUpload(fields, file);
    if (!upload.ok) throw validationError('Datos inválidos', upload.issues);

    return this.service.uploadPhoto(
      auth.tenantId,
      auth.userId,
      dealId,
      upload.value,
    );
  }

  @RequirePermissions('crm.surveys.view')
  @Get('photos/:photoId/file')
  async getPhotoFile(
    @CurrentAuth() auth: AuthContext,
    @Param('dealId', new UuidParamPipe(DEAL_ID_MESSAGE)) dealId: string,
    @Param('photoId', new UuidParamPipe(PHOTO_ID_MESSAGE)) photoId: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const file = await this.service.getPhotoFile(
      auth.tenantId,
      dealId,
      photoId,
    );
    res.set({
      'Cache-Control': 'private, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
    });
    return new StreamableFile(file.data, {
      type: file.contentType,
      length: file.data.length,
    });
  }

  @RequirePermissions('crm.surveys.manage')
  @Delete('photos/:photoId')
  @HttpCode(204)
  async deletePhoto(
    @CurrentAuth() auth: AuthContext,
    @Param('dealId', new UuidParamPipe(DEAL_ID_MESSAGE)) dealId: string,
    @Param('photoId', new UuidParamPipe(PHOTO_ID_MESSAGE)) photoId: string,
  ): Promise<void> {
    await this.service.deletePhoto(auth.tenantId, dealId, photoId);
  }
}
