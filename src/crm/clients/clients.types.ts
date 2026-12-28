/** Sucursal resumida dentro de un cliente (BranchSummary de Go). */
export interface BranchSummary {
  id: string;
  name: string;
  code: string;
}

/** Contacto del cliente (CrmContact de Go). */
export interface CrmContact {
  id: string;
  clientId: string;
  name: string;
  jobTitle: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  isPrimary: boolean;
  createdAt: string;
  updatedAt: string;
}

/** Cliente con su sucursal y el conteo de tratos (ClientResponse de Go). */
export interface ClientResponse {
  id: string;
  branchId: string;
  branch: BranchSummary;
  name: string;
  clientType: 'person' | 'company';
  documentType: string | null;
  firstName: string | null;
  lastName: string | null;
  taxId: string | null;
  email: string | null;
  phone: string | null;
   address: string | null;
   city: string | null;
   departmentId: string | null;
   cityId: string | null;
   notes: string | null;
  status: string;
  dealsCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ClientDetailResponse extends ClientResponse {
  contacts: CrmContact[];
}

export interface ClientListItemResponse extends ClientResponse {
  primaryContact: CrmContact | null;
}

export interface ListClientsResult {
  data: ClientListItemResponse[];
  meta: { page: number; limit: number; total: number; totalPages: number };
}

/** Filtros ya validados de GET /crm/clients. */
export interface ListClientsQuery {
  branchId?: string;
  status?: 'active' | 'archived';
  search: string;
  page: number;
  limit: number;
}

/** Estado de una sucursal para resolverla al crear o cambiarla (BranchStatus de Go). */
export interface BranchStatus {
  id: string;
  status: string;
}

/** Contacto validado. Un opcional ausente (undefined) se guarda como NULL. */
export interface ContactInput {
  id?: string;
  name: string;
  jobTitle?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  isPrimary: boolean;
}

/** Datos validados de creación. branchId ausente = sucursal por defecto. */
export interface CreateClientInput {
  branchId?: string;
  name: string;
  clientType?: 'person' | 'company';
  documentType?: string;
  firstName?: string | null;
  lastName?: string | null;
  taxId?: string | null;
  email?: string | null;
  phone?: string | null;
   address?: string | null;
   city?: string | null;
   departmentId?: string | null;
   cityId?: string | null;
   notes?: string | null;
   contacts: ContactInput[];
}

/** Datos de PATCH: undefined = no tocar, null = NULL, valor = valor. */
export interface UpdateClientInput {
  contacts?: ContactInput[];
  branchId?: string;
  name?: string;
  clientType?: 'person' | 'company';
  documentType?: string;
  firstName?: string | null;
  lastName?: string | null;
  taxId?: string | null;
  email?: string | null;
  phone?: string | null;
   address?: string | null;
   city?: string | null;
   departmentId?: string | null;
   cityId?: string | null;
   notes?: string | null;
 }
