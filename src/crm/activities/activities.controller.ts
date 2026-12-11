import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { ZodValidationPipe } from '../../common/validation/zod-validation.pipe.js';
import type { AuthContext } from '../../security/auth-context.js';
import { CurrentAuth, RequirePermissions } from '../../security/decorators.js';
import { UuidParamPipe } from '../shared/validation.js';
import {
  ACTIVITY_MESSAGES,
  completeActivitySchema,
  createActivitySchema,
  listActivitiesQuerySchema,
  toCreateActivityInput,
  toResultNotes,
  type CompleteActivityBody,
  type CreateActivityBody,
  type ListActivitiesQueryInput,
} from './activities.schemas.js';
import { ActivitiesService } from './activities.service.js';

/** Rutas de actividades (internal/crm/activities.go, RegisterRoutes). Todas exigen permisos; ninguna es pública. */
@Controller('crm/activities')
export class ActivitiesController {
  constructor(private readonly activities: ActivitiesService) {}

  @RequirePermissions('crm.activities.view')
  @Get()
  listActivities(
    @Query(new ZodValidationPipe(listActivitiesQuerySchema))
    query: ListActivitiesQueryInput,
    @CurrentAuth() auth: AuthContext,
  ) {
    return this.activities.listActivities(auth.tenantId, query);
  }

  /** 201 por defecto de Nest (Go: httpx.WriteJSON 201). */
  @RequirePermissions('crm.activities.manage')
  @Post()
  createActivity(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(createActivitySchema)) body: CreateActivityBody,
  ) {
    return this.activities.createActivity(
      auth.tenantId,
      auth.userId,
      toCreateActivityInput(body),
    );
  }

  @RequirePermissions('crm.activities.manage')
  @Post(':id/complete')
  @HttpCode(200)
  completeActivity(
    @Param('id', new UuidParamPipe(ACTIVITY_MESSAGES.id)) id: string,
    @CurrentAuth() auth: AuthContext,
    @Body(
      new ZodValidationPipe(completeActivitySchema, { allowEmptyBody: true }),
    )
    body: CompleteActivityBody | undefined,
  ) {
    return this.activities.completeActivity(
      auth.tenantId,
      id,
      toResultNotes(body),
    );
  }

  @RequirePermissions('crm.activities.manage')
  @Delete(':id')
  @HttpCode(204)
  async deleteActivity(
    @Param('id', new UuidParamPipe(ACTIVITY_MESSAGES.id)) id: string,
    @CurrentAuth() auth: AuthContext,
  ): Promise<void> {
    await this.activities.deleteActivity(auth.tenantId, id);
  }
}
