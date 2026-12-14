/** Registros internos del dominio auth (equivalentes a los structs Go de repository.go). Fechas ya parseadas. */

export interface RegisterRecord {
  name: string;
  email: string;
  passwordHash: string;
  tenantName: string;
  tokenHash: string;
  tokenExpiresAt: Date;
}

export interface ResendRecord {
  email: string;
  tokenHash: string;
  tokenExpiresAt: Date;
}

export interface MailRecipient {
  name: string;
  email: string;
}

export interface MembershipInfo {
  tenantId: string;
  tenantName: string;
  tenantStatus: string;
  roleId: string;
  roleName: string;
}

export interface RefreshRecord {
  userId: string;
  tenantId: string;
  familyId: string;
  tokenHash: string;
  expiresAt: Date;
}

export type RotateRefreshResult =
  | { status: 'rotated'; userId: string; tenantId: string; familyId: string }
  | { status: 'invalid' }
  | { status: 'expired' }
  | { status: 'not_member' }
  | { status: 'tenant_suspended' };

export interface UserAuthRecord {
  id: string;
  email: string | null;
  name: string;
  passwordHash: string;
  emailVerifiedAt: Date | null;
  failedLoginAttempts: number;
  lockedUntil: Date | null;
  lastTenantId: string | null;
  activo?: boolean;
}

export interface UserProfileRecord {
  id: string;
  name: string;
  email: string | null;
  isPlatformAdmin: boolean;
}

export interface ExtendedProfileRecord extends UserProfileRecord {
  primerNombre: string | null;
  segundoNombre: string | null;
  primerApellido: string | null;
  segundoApellido: string | null;
  tipoDocumento: string | null;
  numeroDocumento: string | null;
  razonSocial: string | null;
  telefono: string | null;
  matriculaProfesional: string | null;
  especialidad: string | null;
  departamentoId: string | null;
  ciudadId: string | null;
  direccion: string | null;
  firmaUrl: string | null;
}

export interface ActiveTenantSession {
  id: string;
  name: string;
  role: string;
  permissions: string[];
}

export interface SessionMembership {
  tenantId: string;
  tenantName: string;
  roleId: string;
  roleName: string;
}

export interface SessionResponse {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  activeTenant: ActiveTenantSession;
  memberships: SessionMembership[];
}

export interface ProfileResponse {
  user: UserProfileRecord;
  activeTenant: {
    id: string;
    name: string;
    role: { id: string; name: string };
    permissions: string[];
  };
  memberships: { tenantId: string; tenantName: string; roleName: string }[];
}
