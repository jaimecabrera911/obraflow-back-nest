/** Ciclo de vida de la obra: estados, transiciones y qué se puede registrar en cada uno. */
export const PROJECT_STATUSES = [
  'study',
  'approved',
  'planning',
  'active',
  'paused',
  'review',
  'completed',
  'liquidated',
  'cancelled',
] as const;

export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const STATUS_LABELS: Record<ProjectStatus, string> = {
  study: 'En estudio / Licitación',
  approved: 'Aprobado / Adjudicado',
  planning: 'Planificado / Por iniciar',
  active: 'En ejecución',
  paused: 'Suspendido',
  review: 'En revisión / Subsanación',
  completed: 'Terminado / Entregado',
  liquidated: 'Liquidado / Cerrado',
  cancelled: 'Cancelado',
};

export const TRANSITIONS: Record<ProjectStatus, readonly ProjectStatus[]> = {
  study: ['approved', 'cancelled'],
  approved: ['planning', 'cancelled'],
  planning: ['active', 'cancelled'],
  active: ['paused', 'review', 'cancelled'],
  paused: ['active', 'cancelled'],
  review: ['completed', 'active', 'cancelled'],
  completed: ['liquidated'],
  liquidated: [],
  cancelled: [],
};

export const statusLabel = (status: string): string => STATUS_LABELS[status as ProjectStatus] ?? status;

export const canTransition = (from: string, to: ProjectStatus): boolean =>
  (TRANSITIONS[from as ProjectStatus] ?? []).includes(to);

export type Activity = 'expense' | 'dailylog' | 'progress' | 'clockin' | 'changeorder';

const ALLOWED: Record<Activity, readonly string[]> = {
  expense: ['planning', 'active', 'review'],
  dailylog: ['planning', 'active', 'paused', 'review'],
  progress: ['active', 'review'],
  clockin: ['planning', 'active', 'review'],
  changeorder: ['planning', 'active', 'paused'],
};

export const ACTIVITY_LABELS: Record<Activity, string> = {
  expense: 'registrar gastos',
  dailylog: 'registrar bitácora',
  progress: 'reportar avance',
  clockin: 'marcar entrada',
  changeorder: 'solicitar órdenes de cambio',
};

/**
 * Quien tiene projects.manage registra fuera de la regla, salvo en una obra liquidada (nadie) o cancelada
 * (solo gastos).
 */
export function canRegister(status: string, activity: Activity, isManager: boolean): boolean {
  if (ALLOWED[activity].includes(status)) return true;
  if (!isManager || status === 'liquidated') return false;
  return status !== 'cancelled' || activity === 'expense';
}
