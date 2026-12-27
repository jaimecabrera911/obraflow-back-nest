import { Injectable } from '@nestjs/common';
import { ApiError } from '../common/http/api-error.js';
import { TreasuryService } from '../treasury/treasury.service.js';
import { SupplierCategoriesService } from './supplier-categories.service.js';
import { SuppliersRepository } from './suppliers.repository.js';
import type {
  SaveOfferingInput,
  SaveSupplierInput,
  Supplier,
  SupplierExpenseSummary,
  SupplierListQuery,
  SupplierOffering,
} from './suppliers.types.js';

const supplierNotFound = () =>
  new ApiError(404, 'NOT_FOUND', 'El proveedor no existe');

/** Reglas del directorio de proveedores y sus ofertas. Sin HTTP. */
@Injectable()
export class SuppliersService {
  constructor(
    private readonly repo: SuppliersRepository,
    private readonly categories: SupplierCategoriesService,
    private readonly treasury: TreasuryService,
  ) {}

  /** Resuelve la categoría y valida departamento/ciudad antes de guardar. */
  private async prepare(
    tenantId: string,
    input: SaveSupplierInput,
    currentMethodId?: string | null,
  ): Promise<SaveSupplierInput> {
    if (input.preferredPaymentMethodId) {
      await this.treasury.assertMethodId(tenantId, input.preferredPaymentMethodId, 'preferredPaymentMethodId', currentMethodId);
    }
    if (!(await this.repo.locationIsValid(input.departmentId, input.cityId))) {
      throw new ApiError(
        400,
        'VALIDATION_ERROR',
        input.departmentId
          ? 'La ciudad no pertenece al departamento'
          : 'Seleccione el departamento de la ciudad',
      );
    }
    const category = await this.categories.resolve(tenantId, input);
    return { ...input, category: category.code, categoryId: category.id };
  }

  list(tenantId: string, query: SupplierListQuery): Promise<Supplier[]> {
    return this.repo.list(tenantId, query);
  }

  async get(
    tenantId: string,
    id: string,
  ): Promise<{ supplier: Supplier; offerings: SupplierOffering[] }> {
    const supplier = await this.repo.get(tenantId, id);
    if (!supplier) throw supplierNotFound();
    const offerings = await this.repo.listOfferingsBySupplier(tenantId, id);
    return { supplier, offerings };
  }

  async create(
    tenantId: string,
    userId: string,
    input: SaveSupplierInput,
  ): Promise<Supplier> {
    const id = await this.repo.create(
      tenantId,
      userId,
      await this.prepare(tenantId, input),
    );
    return (await this.repo.get(tenantId, id)) as Supplier;
  }

  async update(
    tenantId: string,
    id: string,
    input: SaveSupplierInput,
  ): Promise<Supplier> {
    const current = input.preferredPaymentMethodId ? await this.repo.get(tenantId, id) : null;
    const found = await this.repo.update(
      tenantId,
      id,
      await this.prepare(tenantId, input, current?.preferredPaymentMethodId),
    );
    if (!found) throw supplierNotFound();
    return (await this.repo.get(tenantId, id)) as Supplier;
  }

  async delete(tenantId: string, id: string): Promise<void> {
    const deleted = await this.repo.delete(tenantId, id);
    if (!deleted) throw supplierNotFound();
  }

  async upsertOffering(
    tenantId: string,
    supplierId: string,
    input: SaveOfferingInput,
  ): Promise<SupplierOffering> {
    if (!(await this.repo.get(tenantId, supplierId))) throw supplierNotFound();
    if (!(await this.repo.catalogItemExists(tenantId, input.catalogItemId))) {
      throw new ApiError(404, 'NOT_FOUND', 'El insumo no existe');
    }
    return this.repo.upsertOffering(tenantId, supplierId, input);
  }

  async deleteOffering(
    tenantId: string,
    supplierId: string,
    offeringId: string,
  ): Promise<void> {
    const deleted = await this.repo.deleteOffering(
      tenantId,
      supplierId,
      offeringId,
    );
    if (!deleted) throw new ApiError(404, 'NOT_FOUND', 'La oferta no existe');
  }

  listByCatalogItem(
    tenantId: string,
    catalogItemId: string,
  ): Promise<SupplierOffering[]> {
    return this.repo.listOfferingsByCatalogItem(tenantId, catalogItemId);
  }

  async expenseSummary(
    tenantId: string,
    supplierId: string,
    projectId?: string,
  ): Promise<SupplierExpenseSummary> {
    if (!(await this.repo.get(tenantId, supplierId))) throw supplierNotFound();
    return this.repo.expenseSummary(tenantId, supplierId, projectId);
  }
}
