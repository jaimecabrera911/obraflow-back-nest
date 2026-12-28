import { type CanActivate, type ExecutionContext, Injectable, mixin, type Type } from '@nestjs/common';
import { ApiError } from '../common/http/api-error.js';
import type { AppRequest } from '../common/http/request-meta.js';
import { DatabaseService } from '../database/database.service.js';
import { ACTIVITY_LABELS, type Activity, canRegister, statusLabel } from './lifecycle.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const projectClosedError = (status: string, activity: Activity) =>
  new ApiError(
    409,
    'PROJECT_CLOSED',
    `La obra está en estado "${statusLabel(status)}"; no admite ${ACTIVITY_LABELS[activity]}.`,
  );

export function assertCanRegister(status: string | null | undefined, activity: Activity, isManager: boolean): void {
  // Sin obra no hay nada que decidir: la ruta responderá su 404.
  if (status && !canRegister(status, activity, isManager)) throw projectClosedError(status, activity);
}

/** Una obra liquidada es inmutable: ni siquiera el propietario crea, edita, elimina ni aprueba registros. */
export function assertNotLiquidated(status: string | null | undefined): void {
  if (status !== 'liquidated') return;
  throw new ApiError(
    409,
    'PROJECT_CLOSED',
    `La obra está en estado "${statusLabel(status)}"; sus gastos, abonos, horas, bitácora y órdenes de cambio ya no se pueden crear, editar, eliminar ni aprobar.`,
  );
}

@Injectable()
export class NotLiquidatedGuard implements CanActivate {
  constructor(private readonly db: DatabaseService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AppRequest>();
    const auth = request.auth;
    const params = request.params as Record<string, string | undefined>;
    const projectId = params.id ?? params.projectId;
    if (!auth || !projectId || !UUID.test(projectId)) return true;

    const { rows } = await this.db.query<{ status: string }>(
      'SELECT status FROM projects WHERE id = $1 AND tenant_id = $2',
      [projectId, auth.tenantId],
    );
    assertNotLiquidated(rows[0]?.status);
    return true;
  }
}

function createGuard(activity: Activity, applies: (body: unknown) => boolean): Type<CanActivate> {
  @Injectable()
  class ProjectActivityGuard implements CanActivate {
    constructor(private readonly db: DatabaseService) {}

    async canActivate(context: ExecutionContext): Promise<boolean> {
      const request = context.switchToHttp().getRequest<AppRequest>();
      const auth = request.auth;
      const params = request.params as Record<string, string | undefined>;
      const projectId = params.id ?? params.projectId;
      if (!auth || !projectId || !UUID.test(projectId) || !applies(request.body)) return true;

      const { rows } = await this.db.query<{ status: string }>(
        'SELECT status FROM projects WHERE id = $1 AND tenant_id = $2',
        [projectId, auth.tenantId],
      );
      assertCanRegister(rows[0]?.status, activity, auth.hasPermission('projects.manage'));
      return true;
    }
  }
  return mixin(ProjectActivityGuard);
}

const always = () => true;
/** Un PATCH de tarea es reporte de avance solo si toca el progreso o el estado de la tarea. */
const touchesProgress = (body: unknown) =>
  typeof body === 'object' && body !== null && ('progressPct' in body || 'status' in body);

/** Corren después de ProjectScopeGuard: un usuario ajeno a la obra sigue recibiendo 404. */
export const ExpenseOpenGuard = createGuard('expense', always);
export const DailyLogOpenGuard = createGuard('dailylog', always);
export const ProgressOpenGuard = createGuard('progress', touchesProgress);
export const ChangeRequestOpenGuard = createGuard('changeorder', always);
