import { Injectable } from '@nestjs/common';
import { ApiError } from '../common/http/api-error.js';
import { isUniqueViolation } from '../common/http/helpers.js';
import { BanksRepository } from './banks.repository.js';
import type { BankRow, SaveBankInput } from './banks.types.js';

/** Bancos base; se cargan la primera vez que un tenant consulta su catálogo. */
export const DEFAULT_BANKS = [
  'Bancolombia',
  'Banco de Bogotá',
  'Davivienda',
  'Banco Popular',
  'Banco de Occidente',
  'BBVA Colombia',
  'Banco Caja Social',
  'Scotiabank Colpatria',
  'Banco AV Villas',
  'Banco Agrario',
  'Banco Falabella',
  'Banco Pichincha',
  'Banco W',
  'Nu Colombia',
  'Nequi',
  'Daviplata',
] as const;

const notFound = () => new ApiError(404, 'NOT_FOUND', 'El banco no existe');
const duplicated = () => new ApiError(409, 'CONFLICT', 'Ya existe un banco con ese nombre');

@Injectable()
export class BanksService {
  constructor(private readonly repo: BanksRepository) {}

  async list(tenantId: string): Promise<BankRow[]> {
    const rows = await this.repo.list(tenantId);
    if (rows.length > 0) return rows;
    await this.repo.insertDefaults(tenantId, DEFAULT_BANKS);
    return this.repo.list(tenantId);
  }

  async create(tenantId: string, input: SaveBankInput): Promise<BankRow> {
    await this.list(tenantId);
    try {
      return await this.repo.create(tenantId, input);
    } catch (err) {
      if (isUniqueViolation(err)) throw duplicated();
      throw err;
    }
  }

  async update(tenantId: string, id: string, input: SaveBankInput): Promise<BankRow> {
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
    const bank = await this.repo.get(tenantId, id);
    if (!bank) throw notFound();
    if ((await this.repo.paymentCount(tenantId, id)) > 0) {
      throw new ApiError(
        409,
        'CONFLICT',
        'El banco tiene abonos asociados; desactívelo en lugar de eliminarlo',
      );
    }
    if ((await this.repo.accountCount(tenantId, id)) > 0) {
      throw new ApiError(409, 'CONFLICT', 'El banco tiene cuentas registradas; desactívelo en lugar de eliminarlo');
    }
    if (!(await this.repo.delete(tenantId, id))) throw notFound();
  }
}
