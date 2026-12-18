import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ApiError } from '../common/http/api-error.js';
import {
  isForeignKeyViolation,
  isRestrictViolation,
  isUniqueViolation,
} from '../common/http/helpers.js';
import { SupplierCategoriesRepository } from './supplier-categories.repository.js';
import type {
  SaveSupplierCategoryInput,
  SupplierCategoryRow,
} from './supplier-categories.types.js';

/** Categorías base; sus códigos coinciden con el texto histórico de `suppliers.category`. */
export const DEFAULT_SUPPLIER_CATEGORIES = [
  { code: 'material', name: 'Materiales / Ferretería' },
  { code: 'finish', name: 'Acabados y Diseño' },
  { code: 'subcontract', name: 'Subcontratista' },
  { code: 'equipment', name: 'Alquiler de Equipos' },
  { code: 'transport', name: 'Transporte / Acarreo' },
  { code: 'general', name: 'General' },
] as const;

const notFound = () =>
  new ApiError(404, 'NOT_FOUND', 'La categoría de proveedor no existe');
const duplicated = () =>
  new ApiError(409, 'CONFLICT', 'Ya existe una categoría con ese nombre');

/** Código estable para categorías nuevas: nombre sin tildes más un sufijo corto. */
export function categoryCode(name: string): string {
  const slug = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 30);
  return `${slug || 'cat'}-${randomUUID().slice(0, 6)}`;
}

@Injectable()
export class SupplierCategoriesService {
  constructor(private readonly repo: SupplierCategoriesRepository) {}

  /** La primera vez que un tenant consulta sus categorías se precargan las base. */
  async list(tenantId: string): Promise<SupplierCategoryRow[]> {
    const rows = await this.repo.list(tenantId);
    if (rows.length > 0) return rows;
    await this.repo.insertDefaults(tenantId, DEFAULT_SUPPLIER_CATEGORIES);
    return this.repo.list(tenantId);
  }

  /** Categoría para guardar un proveedor: por id, o por código histórico (por defecto `general`). */
  async resolve(
    tenantId: string,
    ref: { categoryId?: string; category?: string },
  ): Promise<SupplierCategoryRow> {
    await this.list(tenantId);
    const found = ref.categoryId
      ? await this.repo.get(tenantId, ref.categoryId)
      : await this.repo.getByCode(tenantId, ref.category || 'general');
    if (!found) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'La categoría no existe');
    }
    return found;
  }

  async create(
    tenantId: string,
    input: SaveSupplierCategoryInput,
  ): Promise<SupplierCategoryRow> {
    await this.list(tenantId);
    try {
      return await this.repo.create(tenantId, categoryCode(input.name), input);
    } catch (err) {
      if (isUniqueViolation(err)) throw duplicated();
      throw err;
    }
  }

  async update(
    tenantId: string,
    id: string,
    input: SaveSupplierCategoryInput,
  ): Promise<SupplierCategoryRow> {
    try {
      const row = await this.repo.update(tenantId, id, input);
      if (!row) throw notFound();
      return row;
    } catch (err) {
      if (isUniqueViolation(err)) throw duplicated();
      throw err;
    }
  }

  async delete(tenantId: string, id: string): Promise<void> {
    try {
      if (!(await this.repo.delete(tenantId, id))) throw notFound();
    } catch (err) {
      if (isForeignKeyViolation(err) || isRestrictViolation(err))
        throw new ApiError(
          409,
          'CONFLICT',
          'La categoría tiene proveedores asociados; desactívela en lugar de eliminarla',
        );
      throw err;
    }
  }
}
