import type { PaginationMeta } from '../../common/http/helpers.js';

/** Tipos de actividad válidos (internal/crm/activities.go, ActivityTypes). */
export const ACTIVITY_TYPES: ReadonlySet<string> = new Set([
  'call',
  'meeting',
  'site_visit',
  'email',
  'note',
]);

/** Llamadas, reuniones y visitas exigen fecha programada. */
export function requiresScheduledAt(type: string): boolean {
  return type === 'call' || type === 'meeting' || type === 'site_visit';
}

export interface ActivityResponse {
  id: string;
  clientId: string | null;
  dealId: string | null;
  userId: string | null;
  type: string;
  title: string;
  description: string | null;
  scheduledAt: string | null;
  completedAt: string | null;
  resultNotes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ListActivitiesQuery {
  dealId?: string;
  clientId?: string;
  userId?: string;
  type?: string;
  status?: string;
  page: number;
  limit: number;
}

export interface ListActivitiesResponse {
  data: ActivityResponse[];
  meta: PaginationMeta;
}

export interface CreateActivityInput {
  dealId: string | null;
  clientId: string | null;
  type: string;
  title: string;
  description: string | null;
  scheduledAt: string | null;
}

/** Cliente del trato (solo id y clientId, como DealClientRef de Go). */
export interface DealClientRef {
  id: string;
  clientId: string;
}
