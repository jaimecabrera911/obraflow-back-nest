import type { PaginationMeta } from '../common/http/helpers.js';

export type BranchStatus = 'active' | 'inactive';

/** Equivalente a branches.Branch de Go (JSON camelCase). */
export interface Branch {
  id: string;
  tenantId: string;
  name: string;
  code: string;
  isDefault: boolean;
  status: BranchStatus;
  address: string | null;
  city: string | null;
  phone: string | null;
  email: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ListBranchesQuery {
  status?: BranchStatus;
  search: string;
  page: number;
  limit: number;
}

export interface ListBranchesResult {
  data: Branch[];
  meta: PaginationMeta;
}

export interface CreateBranchInput {
  name: string;
  code: string;
  address: string | null;
  city: string | null;
  phone: string | null;
  email: string | null;
}

/** PATCH: `undefined` = no tocar, `null` = poner NULL, valor = valor. */
export interface UpdateBranchInput {
  name?: string;
  code?: string;
  status?: BranchStatus;
  address?: string | null;
  city?: string | null;
  phone?: string | null;
  email?: string | null;
}
