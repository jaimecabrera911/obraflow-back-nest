import { Injectable } from '@nestjs/common';
import { ApiError } from '../../common/http/api-error.js';
import { SurveysRepository } from './surveys.repository.js';
import type {
  SurveyPhotoFile,
  SurveyPhotoInput,
  SurveyPhotoResponse,
  TechnicalSurveyResponse,
  UpsertSurveyInput,
} from './surveys.types.js';

const DEAL_NOT_FOUND = 'El trato no existe';
const PHOTO_NOT_FOUND = 'La fotografía no existe';

/** Reglas de levantamientos técnicos y fotografías (SurveysService de Go). Sin HTTP. */
@Injectable()
export class SurveysService {
  constructor(private readonly repo: SurveysRepository) {}

  async getSurvey(
    tenantId: string,
    dealId: string,
  ): Promise<TechnicalSurveyResponse> {
    const survey = await this.repo.getSurvey(dealId, tenantId);
    if (!survey) throw new ApiError(404, 'NOT_FOUND', DEAL_NOT_FOUND);
    return survey;
  }

  async upsertSurvey(
    tenantId: string,
    userId: string,
    dealId: string,
    input: UpsertSurveyInput,
  ): Promise<TechnicalSurveyResponse> {
    const survey = await this.repo.upsertSurvey(
      dealId,
      tenantId,
      userId,
      input,
    );
    if (!survey) throw new ApiError(404, 'NOT_FOUND', DEAL_NOT_FOUND);
    return survey;
  }

  async uploadPhoto(
    tenantId: string,
    userId: string,
    dealId: string,
    input: SurveyPhotoInput,
  ): Promise<SurveyPhotoResponse> {
    const exists = await this.repo.dealExistsForTenant(dealId, tenantId);
    if (!exists) throw new ApiError(404, 'NOT_FOUND', DEAL_NOT_FOUND);
    return this.repo.createPhoto(dealId, tenantId, userId, input);
  }

  async getPhotoFile(
    tenantId: string,
    dealId: string,
    photoId: string,
  ): Promise<SurveyPhotoFile> {
    const file = await this.repo.findPhotoFile(dealId, photoId, tenantId);
    if (!file) throw new ApiError(404, 'NOT_FOUND', PHOTO_NOT_FOUND);
    return file;
  }

  async deletePhoto(
    tenantId: string,
    dealId: string,
    photoId: string,
  ): Promise<void> {
    const deleted = await this.repo.deletePhoto(dealId, photoId, tenantId);
    if (!deleted) throw new ApiError(404, 'NOT_FOUND', PHOTO_NOT_FOUND);
  }
}
