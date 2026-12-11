import { Injectable } from '@nestjs/common';
import { ApiError } from '../common/http/api-error.js';
import { isForeignKeyViolation } from '../common/http/helpers.js';
import {
  BranchesRepository,
  branchCodeAlreadyExists,
  branchNotFound,
} from './branches.repository.js';
import type {
  Branch,
  CreateBranchInput,
  ListBranchesQuery,
  ListBranchesResult,
  UpdateBranchInput,
} from './branches.types.js';

/** Reglas de negocio de sucursales (equivalente a branches.Service de Go). Sin HTTP. */
@Injectable()
export class BranchesService {
  constructor(private readonly repo: BranchesRepository) {}

  list(
    tenantId: string,
    query: ListBranchesQuery,
  ): Promise<ListBranchesResult> {
    return this.repo.list(tenantId, query);
  }

  getById(tenantId: string, id: string): Promise<Branch> {
    return this.findOrThrow(id, tenantId);
  }

  async create(tenantId: string, input: CreateBranchInput): Promise<Branch> {
    const existing = await this.repo.findByCode(input.code, tenantId);
    if (existing) throw branchCodeAlreadyExists();
    return this.repo.create(tenantId, input);
  }

  async update(
    tenantId: string,
    id: string,
    input: UpdateBranchInput,
  ): Promise<Branch> {
    const branch = await this.findOrThrow(id, tenantId);

    if (branch.isDefault && input.status === 'inactive') {
      throw new ApiError(
        409,
        'CANNOT_DEACTIVATE_DEFAULT_BRANCH',
        'No se puede desactivar la sucursal por defecto',
      );
    }
    // Solo se comprueba unicidad si el código cambia (comparación sin distinguir mayúsculas).
    if (
      input.code !== undefined &&
      input.code.toLowerCase() !== branch.code.toLowerCase()
    ) {
      const existing = await this.repo.findByCode(input.code, tenantId);
      if (existing && existing.id !== id) throw branchCodeAlreadyExists();
    }

    const updated = await this.repo.update(id, tenantId, input);
    if (!updated) throw branchNotFound();
    return updated;
  }

  async setDefault(tenantId: string, id: string): Promise<Branch> {
    const branch = await this.findOrThrow(id, tenantId);
    if (branch.status === 'inactive') {
      throw new ApiError(
        400,
        'BRANCH_INACTIVE',
        'No se puede establecer como predeterminada una sucursal inactiva',
      );
    }
    if (branch.isDefault) return branch;
    return this.repo.setDefault(id, tenantId);
  }

  async delete(tenantId: string, id: string): Promise<void> {
    const branch = await this.findOrThrow(id, tenantId);
    if (branch.isDefault) {
      throw new ApiError(
        409,
        'CANNOT_DELETE_DEFAULT_BRANCH',
        'No se puede eliminar la sucursal por defecto',
      );
    }
    const refs = await this.repo.countReferences(id, tenantId);
    if (refs > 0) throw branchInUse();
    try {
      await this.repo.delete(id, tenantId);
    } catch (err) {
      // Hay FKs RESTRICT desde crm_deals y projects que el conteo de Go no mira.
      // Go responde 500 aquí; se devuelve el 409 que pide HU-016.
      if (isForeignKeyViolation(err)) throw branchInUse();
      throw err;
    }
  }

  private async findOrThrow(id: string, tenantId: string): Promise<Branch> {
    const branch = await this.repo.findById(id, tenantId);
    if (!branch) throw branchNotFound();
    return branch;
  }
}

function branchInUse(): ApiError {
  return new ApiError(
    409,
    'BRANCH_IN_USE',
    'La sucursal tiene registros asociados y no puede ser eliminada',
  );
}
