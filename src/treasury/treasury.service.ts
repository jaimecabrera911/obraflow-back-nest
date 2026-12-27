import { Injectable } from '@nestjs/common';
import { ApiError, validationError } from '../common/http/api-error.js';
import { isUniqueViolation } from '../common/http/helpers.js';
import { TreasuryRepository } from './treasury.repository.js';
import type { BankAccount, BankAccountInput, PaymentMethod, PaymentMethodInput } from './treasury.types.js';

/** Medios base [nombre, exige banco]; se cargan la primera vez que un tenant los usa. */
export const DEFAULT_PAYMENT_METHODS = [
  ['Transferencia', true],
  ['Efectivo', false],
  ['Consignación', true],
  ['Tarjeta', true],
  ['Cheque', true],
  ['Otro', false],
] as const;

const invalid = (path: string, message: string) => validationError('Datos inválidos', [{ path, message }]);
const methodNotFound = () => new ApiError(404, 'NOT_FOUND', 'El medio de pago no existe');
const accountNotFound = () => new ApiError(404, 'NOT_FOUND', 'La cuenta no existe');

async function unique<T>(message: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (isUniqueViolation(error)) throw new ApiError(409, 'CONFLICT', message);
    throw error;
  }
}
const DUPLICATED_METHOD = 'Ya existe un medio de pago con ese nombre';
const DUPLICATED_ACCOUNT = 'Esa cuenta ya está registrada en ese banco';

@Injectable()
export class TreasuryService {
  constructor(private readonly repo: TreasuryRepository) {}

  async listMethods(tenantId: string): Promise<PaymentMethod[]> {
    const methods = await this.repo.listMethods(tenantId);
    if (methods.length > 0) return methods;
    await this.repo.insertDefaultMethods(tenantId, DEFAULT_PAYMENT_METHODS);
    return this.repo.listMethods(tenantId);
  }

  async createMethod(tenantId: string, input: PaymentMethodInput): Promise<PaymentMethod> {
    await this.listMethods(tenantId);
    return unique(DUPLICATED_METHOD, () => this.repo.createMethod(tenantId, input));
  }

  async updateMethod(tenantId: string, id: string, patch: Partial<PaymentMethodInput>): Promise<PaymentMethod> {
    const current = (await this.listMethods(tenantId)).find((m) => m.id === id);
    if (!current) throw methodNotFound();
    const updated = await unique(DUPLICATED_METHOD, () => this.repo.updateMethod(tenantId, id, { ...current, ...patch }));
    if (!updated) throw methodNotFound();
    return updated;
  }

  async deleteMethod(tenantId: string, id: string): Promise<void> {
    const current = (await this.listMethods(tenantId)).find((m) => m.id === id);
    if (!current) throw methodNotFound();
    if (await this.repo.methodInUse(tenantId, current)) {
      throw new ApiError(409, 'CONFLICT', 'El medio de pago ya se usó; desactívelo en lugar de eliminarlo');
    }
    await this.repo.deleteMethod(tenantId, id);
  }

  /**
   * Nombre canónico del medio activo que se va a guardar. El valor que el registro ya tenía se conserva
   * aunque el medio se haya desactivado o renombrado.
   */
  async resolveMethodName(tenantId: string, raw: string, path: string, current?: string | null): Promise<string> {
    const name = raw.trim();
    if (current && name === current) return current;
    const match = (await this.listMethods(tenantId)).find(
      (m) => m.isActive && m.name.toLocaleLowerCase('es') === name.toLocaleLowerCase('es'),
    );
    if (!match) throw invalid(path, 'El medio de pago no existe o está inactivo');
    return match.name;
  }

  /** Medio preferido de un proveedor: activo, salvo que ya fuera el suyo. */
  async assertMethodId(tenantId: string, id: string, path: string, currentId?: string | null): Promise<void> {
    if (id === currentId) return;
    const match = (await this.listMethods(tenantId)).find((m) => m.id === id);
    if (!match?.isActive) throw invalid(path, 'El medio de pago no existe o está inactivo');
  }

  /** Cuenta de la empresa para un abono: activa, salvo que ya fuera la del abono. */
  async companyAccount(tenantId: string, id: string, currentId?: string | null): Promise<BankAccount> {
    const account = await this.repo.findAccount(tenantId, id);
    if (!account || account.supplierId !== null) throw invalid('bankAccountId', 'La cuenta seleccionada no existe');
    if (!account.isActive && id !== currentId) throw invalid('bankAccountId', 'La cuenta seleccionada está inactiva');
    return account;
  }

  async listAccounts(tenantId: string, supplierId: string | null): Promise<BankAccount[]> {
    if (supplierId) await this.assertSupplier(tenantId, supplierId);
    return this.repo.listAccounts(tenantId, supplierId);
  }

  async createAccount(tenantId: string, supplierId: string | null, input: BankAccountInput): Promise<BankAccount> {
    if (supplierId) await this.assertSupplier(tenantId, supplierId);
    await this.assertBank(tenantId, input.bankId);
    const id = await unique(DUPLICATED_ACCOUNT, () => this.repo.createAccount(tenantId, supplierId, input));
    return (await this.repo.findAccount(tenantId, id)) as BankAccount;
  }

  async updateAccount(
    tenantId: string,
    supplierId: string | null,
    id: string,
    patch: Partial<BankAccountInput>,
  ): Promise<BankAccount> {
    const current = await this.ownedAccount(tenantId, supplierId, id);
    if (patch.bankId && patch.bankId !== current.bankId) await this.assertBank(tenantId, patch.bankId);
    await unique(DUPLICATED_ACCOUNT, () => this.repo.updateAccount(tenantId, id, { ...current, ...patch }));
    return (await this.repo.findAccount(tenantId, id)) as BankAccount;
  }

  async deleteAccount(tenantId: string, supplierId: string | null, id: string): Promise<void> {
    await this.ownedAccount(tenantId, supplierId, id);
    if (await this.repo.accountInUse(tenantId, id)) {
      throw new ApiError(409, 'CONFLICT', 'La cuenta tiene abonos asociados; desactívela en lugar de eliminarla');
    }
    await this.repo.deleteAccount(tenantId, id);
  }

  /** La ruta decide el dueño: una cuenta de otro dueño responde 404. */
  private async ownedAccount(tenantId: string, supplierId: string | null, id: string): Promise<BankAccount> {
    const account = await this.repo.findAccount(tenantId, id);
    if (!account || account.supplierId !== supplierId) throw accountNotFound();
    return account;
  }

  private async assertSupplier(tenantId: string, supplierId: string): Promise<void> {
    if (!(await this.repo.supplierExists(tenantId, supplierId))) {
      throw new ApiError(404, 'NOT_FOUND', 'El proveedor no existe');
    }
  }

  private async assertBank(tenantId: string, bankId: string): Promise<void> {
    const bank = await this.repo.findBank(tenantId, bankId);
    if (!bank) throw invalid('bankId', 'El banco seleccionado no existe');
    if (!bank.isActive) throw invalid('bankId', 'El banco seleccionado está inactivo');
  }
}
