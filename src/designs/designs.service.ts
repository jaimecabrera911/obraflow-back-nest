import { Injectable } from '@nestjs/common';
import { ApiError } from '../common/http/api-error.js';
import { isUniqueViolation } from '../common/http/helpers.js';
import type { SaveDesignInput } from './designs.dto.js';
import {
  type DesignListQuery,
  DesignsRepository,
  type DesignPhoto,
  type DesignPhotoFile,
  type DesignProject,
} from './designs.repository.js';

@Injectable()
export class DesignsService {
  constructor(private readonly repo: DesignsRepository) {}

  list(tenantId: string, query: DesignListQuery): Promise<DesignProject[]> {
    return this.repo.list(tenantId, query);
  }

  async get(tenantId: string, id: string): Promise<DesignProject> {
    const item = await this.repo.findById(id, tenantId);
    if (!item)
      throw new ApiError(404, 'NOT_FOUND', 'El proyecto de diseño no existe');
    return item;
  }

  async create(
    tenantId: string,
    userId: string,
    input: SaveDesignInput,
  ): Promise<DesignProject> {
    await this.assertDealExists(input.dealId, tenantId);
    await this.assertProjectExists(input.projectId, tenantId);
    try {
      return await this.repo.create(tenantId, userId, input);
    } catch (err) {
      if (isUniqueViolation(err))
        throw new ApiError(
          409,
          'CONFLICT',
          'Ya existe un proyecto de diseño con ese ID',
        );
      throw err;
    }
  }

  async update(
    tenantId: string,
    id: string,
    input: SaveDesignInput,
  ): Promise<DesignProject> {
    await this.assertDealExists(input.dealId, tenantId);
    await this.assertProjectExists(input.projectId, tenantId);
    const item = await this.repo.update(id, tenantId, input);
    if (!item)
      throw new ApiError(404, 'NOT_FOUND', 'El proyecto de diseño no existe');
    return item;
  }

  async delete(tenantId: string, id: string): Promise<void> {
    const deleted = await this.repo.delete(id, tenantId);
    if (!deleted)
      throw new ApiError(404, 'NOT_FOUND', 'El proyecto de diseño no existe');
  }

  async uploadPhoto(
    tenantId: string,
    userId: string,
    designId: string,
    contentType: string,
    data: Buffer,
  ): Promise<DesignPhoto> {
    const exists = await this.repo.designExistsForTenant(designId, tenantId);
    if (!exists)
      throw new ApiError(404, 'NOT_FOUND', 'El proyecto de diseño no existe');
    return this.repo.createPhoto(designId, tenantId, userId, contentType, data);
  }

  async getPhotoFile(
    tenantId: string,
    designId: string,
    photoId: string,
  ): Promise<DesignPhotoFile> {
    const file = await this.repo.findPhotoFile(designId, photoId, tenantId);
    if (!file) throw new ApiError(404, 'NOT_FOUND', 'La imagen no existe');
    return file;
  }

  async deletePhoto(
    tenantId: string,
    designId: string,
    photoId: string,
  ): Promise<void> {
    const deleted = await this.repo.deletePhoto(designId, photoId, tenantId);
    if (!deleted) throw new ApiError(404, 'NOT_FOUND', 'La imagen no existe');
  }

  private async assertDealExists(
    dealId: string | null,
    tenantId: string,
  ): Promise<void> {
    if (dealId === null) return;
    const exists = await this.repo.dealExistsForTenant(dealId, tenantId);
    if (!exists)
      throw new ApiError(404, 'NOT_FOUND', 'El trato asociado no existe');
  }

  private async assertProjectExists(
    projectId: string | null,
    tenantId: string,
  ): Promise<void> {
    if (projectId === null) return;
    const exists = await this.repo.projectExistsForTenant(projectId, tenantId);
    if (!exists)
      throw new ApiError(404, 'NOT_FOUND', 'El proyecto asociado no existe');
  }
}
