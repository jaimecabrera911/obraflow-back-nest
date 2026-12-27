import type { SessionResponse } from '../auth/auth.types.js';

/** Equivalente a InvitationResponse de internal/invitations (JSON camelCase). */
export interface InvitationResponse {
  id: string;
  email: string;
  roleId: string;
  expiresAt: string;
}

export interface RoleRef {
  id: string;
  name: string;
}

/** Rol destino de una invitación. */
export interface AssignableRole extends RoleRef {
  active: boolean;
}

export interface InviterRef {
  id: string;
  name: string;
  email: string;
}

/** Equivalente a PendingInvitationItem de Go. */
export interface PendingInvitationItem {
  id: string;
  email: string;
  role: RoleRef;
  invitedBy: InviterRef;
  expiresAt: string;
  createdAt: string;
}

export interface AcceptedTenant {
  tenantId: string;
  tenantName: string;
}

/** Resultado del repositorio tras aceptar (equivalente a AcceptRepoResult de Go). */
export type AcceptRepoResult =
  | {
      branch: 'created';
      userId: string;
      tenantId: string;
      tenantName: string;
      roleId: string;
      roleName: string;
      permissions: string[];
      familyId: string;
      refreshToken: string;
    }
  | { branch: 'existing'; tenantId: string; tenantName: string };

/** Resultado del servicio: sesión (cuenta nueva, 201) o tenant (cuenta existente, 200). */
export type AcceptResult =
  | { status: 'created'; session: SessionResponse }
  | { status: 'existing'; tenant: AcceptedTenant };
