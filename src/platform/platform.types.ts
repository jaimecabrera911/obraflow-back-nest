import type { PaginationMeta } from '../common/http/helpers.js';

/** Filtros ya validados de GET /platform/tenants. */
export interface ListTenantsQuery {
  status?: string;
  search: string;
  page: number;
  limit: number;
}

export interface ListUsersQuery {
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

export interface PlatformTenantMember {
  userId: string;
  name: string;
  email: string;
  roleName: string;
  joinedAt: string;
}

export interface PlatformTenantInvitation {
  id: string;
  email: string;
  roleName: string;
  createdAt: string;
  expiresAt: string;
}

export interface PlatformTenantOverview {
  tenant: PlatformTenantDetail;
  members: PlatformTenantMember[];
  pendingInvitations: PlatformTenantInvitation[];
  usage: {
    projectsCount: number;
    dealsCount: number;
    budgetsCount: number;
  };
}

export interface PlatformUserMembership {
  tenantId: string;
  tenantName: string;
  roleName: string;
}

export interface PlatformUserItem {
  id: string;
  name: string;
  email: string;
  isPlatformAdmin: boolean;
  emailVerifiedAt: string | null;
  lockedUntil: string | null;
  failedLoginAttempts: number;
  memberships: PlatformUserMembership[];
}

export interface ListPlatformUsersResponse {
  data: PlatformUserItem[];
  meta: PaginationMeta;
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
