import { describe, expect, it, vi } from 'vitest';
import { allPermissionKeys, SYSTEM_ROLES } from '../auth/permissions.js';
import type { PaymentsRepository } from '../payments/payments.repository.js';
import { PaymentsService } from '../payments/payments.service.js';
import { AuthContext } from '../security/auth-context.js';
import { TreasuryController } from './treasury.controller.js';
import type { TreasuryRepository } from './treasury.repository.js';
import { CreateBankAccountBody } from './treasury.schemas.js';
import { TreasuryService } from './treasury.service.js';
import type { BankAccount, PaymentMethod } from './treasury.types.js';

const method = (name: string, isActive = true): PaymentMethod => ({ id: name, name, requiresBank: false, isActive, sortOrder: 1 });
const account = (partial: Partial<BankAccount> = {}): BankAccount => ({
  id: 'a1',
  bankId: 'b1',
  bankName: 'Banco',
  accountType: 'savings',
  accountNumber: '123',
  isActive: true,
  supplierId: null,
  createdAt: '2026-12-27T00:00:00.000Z',
  updatedAt: '2026-12-27T00:00:00.000Z',
  ...partial,
});

function setup(overrides: Record<string, unknown> = {}) {
  const repo = {
    listMethods: vi.fn().mockResolvedValue([method('Efectivo'), method('Cheque', false)]),
    insertDefaultMethods: vi.fn(),
    methodInUse: vi.fn().mockResolvedValue(false),
    deleteMethod: vi.fn(),
    findAccount: vi.fn().mockResolvedValue(account()),
    accountInUse: vi.fn().mockResolvedValue(false),
    deleteAccount: vi.fn(),
    ...overrides,
  };
  return { repo, service: new TreasuryService(repo as unknown as TreasuryRepository) };
}

describe('tesorería', () => {
  it('solo el propietario recibe treasury.manage por defecto', () => {
    const has = (name: string) => SYSTEM_ROLES.find((r) => r.name === name)!.permissions.includes('treasury.manage');
    expect([has('owner'), has('admin'), has('member')]).toEqual([true, false, false]);
    expect(allPermissionKeys()).toContain('treasury.manage');
  });

  it('carga los medios base la primera vez', async () => {
    const listMethods = vi.fn().mockResolvedValueOnce([]).mockResolvedValue([method('Efectivo')]);
    const { repo, service } = setup({ listMethods });
    await service.listMethods('t1');
    expect(repo.insertDefaultMethods).toHaveBeenCalledOnce();
  });

  it('usa el nombre canónico del medio activo y conserva el valor que ya tenía', async () => {
    const { service } = setup();
    await expect(service.resolveMethodName('t1', ' efectivo ', 'method')).resolves.toBe('Efectivo');
    await expect(service.resolveMethodName('t1', 'Cheque', 'method')).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    await expect(service.resolveMethodName('t1', 'Trueque', 'method', 'Trueque')).resolves.toBe('Trueque');
  });

  it('sin treasury.manage solo lista los medios activos', async () => {
    const controller = new TreasuryController(setup().service);
    const names = async (...perms: string[]) =>
      (await controller.listMethods(new AuthContext('u1', 't1', 's1', 'r1', new Set(perms)))).data.map((m) => m.name);
    await expect(names('costing.view')).resolves.toEqual(['Efectivo']);
    await expect(names('treasury.manage')).resolves.toEqual(['Efectivo', 'Cheque']);
  });

  it('no elimina un medio ni una cuenta ya usados', async () => {
    const { repo, service } = setup({
      methodInUse: vi.fn().mockResolvedValue(true),
      accountInUse: vi.fn().mockResolvedValue(true),
    });
    await expect(service.deleteMethod('t1', 'Efectivo')).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(service.deleteAccount('t1', null, 'a1')).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(repo.deleteMethod).not.toHaveBeenCalled();
    expect(repo.deleteAccount).not.toHaveBeenCalled();
  });

  it('una cuenta de otro dueño no existe para la ruta ni para un abono', async () => {
    const { service } = setup({ findAccount: vi.fn().mockResolvedValue(account({ supplierId: 's1' })) });
    await expect(service.deleteAccount('t1', null, 'a1')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(service.deleteAccount('t1', 's2', 'a1')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(service.companyAccount('t1', 'a1')).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('el número de cuenta admite dígitos, espacios y guiones', () => {
    const body = { bankId: '11111111-1111-4111-8111-111111111111', accountType: 'savings' };
    expect(CreateBankAccountBody.parse({ ...body, accountNumber: ' 012-345 6 ' }).accountNumber).toBe('012-345 6');
    expect(CreateBankAccountBody.safeParse({ ...body, accountNumber: '12a' }).success).toBe(false);
    expect(CreateBankAccountBody.safeParse({ ...body, accountNumber: '-' }).success).toBe(false);
  });
});

describe('abono con cuenta de la empresa', () => {
  const run = (bankId?: string) => {
    const repo = { findProject: vi.fn().mockResolvedValue({ id: 'p1' }), addPayment: vi.fn().mockResolvedValue({}) };
    const service = new PaymentsService(repo as unknown as PaymentsRepository, setup().service);
    const result = service.createPayment('t1', 'p1', 'u1', { amount: 10, method: 'Efectivo', bankAccountId: 'a1', bankId });
    return { repo, result };
  };

  it('toma el banco de la cuenta', async () => {
    const { repo, result } = run();
    await result;
    expect(repo.addPayment).toHaveBeenCalledWith('t1', 'p1', 'u1', expect.objectContaining({ bankId: 'b1', bankAccountId: 'a1' }));
  });

  it('rechaza un banco distinto al de la cuenta', async () => {
    const { repo, result } = run('otro');
    await expect(result).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(repo.addPayment).not.toHaveBeenCalled();
  });
});
