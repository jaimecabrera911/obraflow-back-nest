import { Injectable } from '@nestjs/common';
import { ApiError } from '../../common/http/api-error.js';
import {
  isForeignKeyViolation,
  isRestrictViolation,
  isUniqueViolation,
} from '../../common/http/helpers.js';
import { GroupsRepository } from './groups.repository.js';
import type { CatalogGroup, SaveGroupInput } from './groups.types.js';

const notFound = () => new ApiError(404, 'NOT_FOUND', 'El grupo no existe');
const duplicate = () =>
  new ApiError(
    409,
    'CONFLICT',
    'Ya existe un grupo con ese nombre en el mismo nivel',
  );

@Injectable()
export class GroupsService {
  constructor(private readonly repo: GroupsRepository) {}

  list(tenantId: string): Promise<CatalogGroup[]> {
    return this.repo.list(tenantId);
  }

  async create(tenantId: string, input: SaveGroupInput): Promise<CatalogGroup> {
    try {
      return await this.repo.create(tenantId, input);
    } catch (err) {
      if (isUniqueViolation(err)) throw duplicate();
      throw err;
    }
  }

  async update(
    tenantId: string,
    id: string,
    input: SaveGroupInput,
  ): Promise<CatalogGroup> {
    try {
      const group = await this.repo.update(tenantId, id, input);
      if (!group) throw notFound();
      return group;
    } catch (err) {
      if (isUniqueViolation(err)) throw duplicate();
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
          'El grupo tiene subgrupos o ítems asignados; muévelos o desactívalo en lugar de eliminarlo',
        );
      throw err;
    }
  }
}
