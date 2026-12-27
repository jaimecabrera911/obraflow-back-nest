import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { ApiError } from '../common/http/api-error.js';
import type { AppRequest } from '../common/http/request-meta.js';
import { DatabaseService } from '../database/database.service.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const projectClosedError = () =>
  new ApiError(409, 'PROJECT_CLOSED', 'La obra ya fue entregada; no admite nuevos registros.');

/**
 * En una obra entregada solo registra quien tiene projects.manage. Corre después de ProjectScopeGuard
 * (un usuario ajeno a la obra sigue recibiendo 404).
 */
@Injectable()
export class ProjectOpenGuard implements CanActivate {
  constructor(private readonly db: DatabaseService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AppRequest>();
    const auth = request.auth;
    if (!auth || auth.hasPermission('projects.manage')) return true;

    const params = request.params as Record<string, string | undefined>;
    const projectId = params.id ?? params.projectId;
    if (!projectId || !UUID.test(projectId)) return true;

    const { rows } = await this.db.query<{ status: string }>(
      'SELECT status FROM projects WHERE id = $1 AND tenant_id = $2',
      [projectId, auth.tenantId],
    );
    if (rows[0]?.status === 'completed') throw projectClosedError();
    return true;
  }
}
