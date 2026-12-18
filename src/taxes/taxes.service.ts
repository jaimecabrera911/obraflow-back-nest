import { Injectable } from '@nestjs/common';
import { ApiError } from '../common/http/api-error.js';
import {
  isForeignKeyViolation,
  isRestrictViolation,
  isUniqueViolation,
} from '../common/http/helpers.js';
import { TaxesRepository } from './taxes.repository.js';
import type { SaveTaxRateInput, TaxRate } from './taxes.types.js';

/** Impuestos base de Colombia. Las tasas son editables por el tenant (p. ej. ReteICA varía por municipio). */
export const DEFAULT_TAX_RATES: readonly SaveTaxRateInput[] = [
  { name: 'IVA 19%', kind: 'iva', ratePercent: 19, isActive: true },
  { name: 'IVA 5%', kind: 'iva', ratePercent: 5, isActive: true },
  {
    name: 'Impoconsumo 8%',
    kind: 'impoconsumo',
    ratePercent: 8,
    isActive: true,
  },
  {
    name: 'Retefuente compras 2.5%',
    kind: 'retention',
    ratePercent: 2.5,
    isActive: true,
  },
  {
    name: 'ReteICA 0.966%',
    kind: 'retention',
    ratePercent: 0.966,
    isActive: true,
  },
];

const notFound = () => new ApiError(404, 'NOT_FOUND', 'El impuesto no existe');

@Injectable()
export class TaxesService {
  constructor(private readonly repo: TaxesRepository) {}

  /** La primera vez que un tenant consulta sus impuestos se precargan los de Colombia. */
  async list(tenantId: string): Promise<TaxRate[]> {
    const taxes = await this.repo.list(tenantId);
    if (taxes.length > 0) return taxes;
    await this.repo.insertDefaults(tenantId, DEFAULT_TAX_RATES);
    return this.repo.list(tenantId);
  }

  async create(tenantId: string, input: SaveTaxRateInput): Promise<TaxRate> {
    try {
      return await this.repo.create(tenantId, input);
    } catch (err) {
      if (isUniqueViolation(err))
        throw new ApiError(
          409,
          'CONFLICT',
          'Ya existe un impuesto con ese nombre',
        );
      throw err;
    }
  }

  async update(
    tenantId: string,
    id: string,
    input: SaveTaxRateInput,
  ): Promise<TaxRate> {
    try {
      const tax = await this.repo.update(id, tenantId, input);
      if (!tax) throw notFound();
      return tax;
    } catch (err) {
      if (isUniqueViolation(err))
        throw new ApiError(
          409,
          'CONFLICT',
          'Ya existe un impuesto con ese nombre',
        );
      throw err;
    }
  }

  async delete(tenantId: string, id: string): Promise<void> {
    try {
      if (!(await this.repo.delete(id, tenantId))) throw notFound();
    } catch (err) {
      if (isForeignKeyViolation(err) || isRestrictViolation(err))
        throw new ApiError(
          409,
          'CONFLICT',
          'El impuesto está asociado a insumos; desactívelo en lugar de eliminarlo',
        );
      throw err;
    }
  }
}
