import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { ApiError } from '../common/http/api-error.js';
import type { AppRequest } from '../common/http/request-meta.js';
import { DatabaseService } from '../database/database.service.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Acota las rutas `.../projects/:id/...` a las obras asignadas al usuario. Corre después de SecurityGuard
 * (ya hay request.auth). Con projects.view_all pasa; si no, exige fila en project_members y responde 404
 * (no 403) para no revelar que la obra existe. Un id que no es UUID lo rechaza el pipe de la ruta.
 */
@Injectable()
export class ProjectScopeGuard implements CanActivate {
  constructor(private readonly db: DatabaseService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AppRequest>();
    const auth = request.auth;
    if (!auth || auth.hasPermission('projects.view_all')) return true;

    const params = request.params as Record<string, string | undefined>;
    const projectId = params.id ?? params.projectId;
    if (!projectId || !UUID.test(projectId)) return true;

    const { rowCount } = await this.db.query(
      'SELECT 1 FROM project_members WHERE project_id = $1 AND user_id = $2 AND tenant_id = $3',
      [projectId, auth.userId, auth.tenantId],
    );
    if (!rowCount) throw new ApiError(404, 'NOT_FOUND', 'El proyecto no existe');
    return true;
  }
}
