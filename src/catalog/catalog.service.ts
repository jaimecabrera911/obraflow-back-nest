import { Injectable } from '@nestjs/common';
import { ApiError } from '../common/http/api-error.js';
import { isUniqueViolation } from '../common/http/helpers.js';
import { CatalogRepository } from './catalog.repository.js';
import { DEFAULT_SEED_ITEMS } from './catalog.seed.js';
import type {
  CatalogItem,
  CatalogListQuery,
  SaveCatalogItemInput,
} from './catalog.types.js';

function itemNotFound(): ApiError {
  return new ApiError(404, 'NOT_FOUND', 'El insumo no existe');
}

/** Reglas del catálogo de insumos (equivalente a catalog.Service de Go). Sin HTTP. */
@Injectable()
export class CatalogService {
  constructor(private readonly repo: CatalogRepository) {}

  list(tenantId: string, query: CatalogListQuery): Promise<CatalogItem[]> {
    return this.repo.list(tenantId, query);
  }

  async create(
    tenantId: string,
    userId: string,
    input: SaveCatalogItemInput,
  ): Promise<CatalogItem> {
    try {
      return await this.repo.create(tenantId, userId, input);
    } catch (err) {
      // El único índice único de catalog_items es la PK: el conflicto es de ID.
      if (isUniqueViolation(err)) {
        throw new ApiError(409, 'CONFLICT', 'Ya existe un insumo con ese ID');
      }
      throw err;
    }
  }

  /**
   * Inserta los insumos de ejemplo cuyo código no exista ya en el tenant y devuelve el catálogo.
   * No es transaccional (igual que el Go): un fallo a mitad deja los anteriores insertados.
   */
  async seedDefaults(tenantId: string, userId: string): Promise<CatalogItem[]> {
    const existing = await this.repo.list(tenantId, {
      category: '',
      search: '',
    });
    const existingCodes = new Set(
      existing.map((it) => it.code).filter((code): code is string => !!code),
    );
    for (const seed of DEFAULT_SEED_ITEMS) {
      if (seed.code !== null && existingCodes.has(seed.code)) continue;
      await this.repo.create(tenantId, userId, seed);
    }
    return this.repo.list(tenantId, { category: '', search: '' });
  }

  async get(tenantId: string, id: string): Promise<CatalogItem> {
    const items = await this.repo.list(tenantId, { category: '', search: '' });
    const item = items.find((it) => it.id === id);
    if (!item) throw itemNotFound();
    return item;
  }

  async update(
    tenantId: string,
    id: string,
    input: SaveCatalogItemInput,
  ): Promise<CatalogItem> {
    const item = await this.repo.update(id, tenantId, input);
    if (!item) throw itemNotFound();
    return item;
  }

  async delete(tenantId: string, id: string): Promise<void> {
    const deleted = await this.repo.delete(id, tenantId);
    if (!deleted) throw itemNotFound();
  }
}
