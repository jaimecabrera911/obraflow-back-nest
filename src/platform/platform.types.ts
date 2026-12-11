import type { PaginationMeta } from '../common/http/helpers.js';

/** Filtros ya validados de GET /platform/tenants. */
export interface ListTenantsQuery {
  status?: string;
  search: string;
  page: number;
  limit: number;
}

export interface PlatformTenantItem {
  id: string;
  name: string;
  status: string;
  memberCount: number;
  createdAt: string;
}

export interface ListTenantsResponse {
  data: PlatformTenantItem[];
  meta: PaginationMeta;
}

export interface PlatformTenantDetail {
  id: string;
  name: string;
  status: string;
  suspendedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreatedTenantSummary {
  id: string;
  name: string;
  status: string;
}

export interface CreatedInvitationSummary {
  id: string;
  email: string;
  expiresAt: string;
}

export interface CreatePlatformTenantResponse {
  tenant: CreatedTenantSummary;
  invitation: CreatedInvitationSummary;
}
