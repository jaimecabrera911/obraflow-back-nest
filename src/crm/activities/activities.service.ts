import { Injectable } from '@nestjs/common';
import { ApiError } from '../../common/http/api-error.js';
import { ActivitiesRepository } from './activities.repository.js';
import type {
  ActivityResponse,
  CreateActivityInput,
  ListActivitiesQuery,
  ListActivitiesResponse,
} from './activities.types.js';

/** Equivale a ActivitiesService (internal/crm/activities.go). */
@Injectable()
export class ActivitiesService {
  constructor(private readonly repo: ActivitiesRepository) {}

  listActivities(
    tenantId: string,
    query: ListActivitiesQuery,
  ): Promise<ListActivitiesResponse> {
    return this.repo.listActivities(tenantId, query);
  }

  /** Si hay trato y no hay cliente, el cliente es el del trato. Comprueba que el cliente sea del tenant. */
  async createActivity(
    tenantId: string,
    userId: string,
    input: CreateActivityInput,
  ): Promise<ActivityResponse> {
    let clientId = input.clientId;
    if (input.dealId !== null) {
      const deal = await this.repo.findDealForTenant(input.dealId, tenantId);
      if (!deal) {
        throw new ApiError(404, 'NOT_FOUND', 'El trato no existe');
      }
      clientId ??= deal.clientId;
    }
    if (clientId !== null) {
      const exists = await this.repo.findClientForTenant(clientId, tenantId);
      if (!exists) {
        throw new ApiError(404, 'NOT_FOUND', 'El cliente no existe');
      }
    }
    return this.repo.createActivity(tenantId, userId, { ...input, clientId });
  }

  async completeActivity(
    tenantId: string,
    id: string,
    resultNotes: string | null,
  ): Promise<ActivityResponse> {
    const current = await this.repo.findActivityById(id, tenantId);
    if (!current) {
      throw new ApiError(404, 'NOT_FOUND', 'La actividad no existe');
    }
    if (current.completedAt !== null) {
      throw new ApiError(
        409,
        'ACTIVITY_ALREADY_COMPLETED',
        'La actividad ya está completada',
      );
    }
    const updated = await this.repo.completeActivity(id, tenantId, resultNotes);
    if (!updated) {
      throw new ApiError(404, 'NOT_FOUND', 'La actividad no existe');
    }
    return updated;
  }

  async deleteActivity(tenantId: string, id: string): Promise<void> {
    const deleted = await this.repo.deleteActivity(id, tenantId);
    if (!deleted) {
      throw new ApiError(404, 'NOT_FOUND', 'La actividad no existe');
    }
  }
}
