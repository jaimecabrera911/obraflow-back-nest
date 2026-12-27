import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../common/http/api-error.js';
import type { BanksRepository } from './banks.repository.js';
import { BanksService, DEFAULT_BANKS } from './banks.service.js';
import type { BankRow } from './banks.types.js';

function svc(repo: Partial<Record<keyof BanksRepository, unknown>>) {
  return new BanksService(repo as unknown as BanksRepository);
}

const bank: BankRow = { id: 'b1', name: 'Bancolombia', sortOrder: 1, isActive: true };

function expectApiError(result: Promise<unknown>, code: string, status: number) {
  return result.then(
    () => {
      throw new Error('expected rejection');
    },
    (err: unknown) => {
      expect(err).toBeInstanceOf(ApiError);
      expect((err as ApiError).code).toBe(code);
      expect((err as ApiError).getStatus()).toBe(status);
    },
  );
}

describe('BanksService', () => {
  it('precarga los bancos base la primera vez que el tenant consulta', async () => {
    const insertDefaults = vi.fn().mockResolvedValue(undefined);
    const list = vi.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([bank]);
    const service = svc({ list, insertDefaults });

    await expect(service.list('t1')).resolves.toEqual([bank]);
    expect(insertDefaults).toHaveBeenCalledWith('t1', DEFAULT_BANKS);
  });

  it('no vuelve a precargar si el tenant ya tiene bancos', async () => {
    const insertDefaults = vi.fn();
    const service = svc({ list: vi.fn().mockResolvedValue([bank]), insertDefaults });
    await expect(service.list('t1')).resolves.toEqual([bank]);
    expect(insertDefaults).not.toHaveBeenCalled();
  });

  it('crear con nombre duplicado responde 409 CONFLICT', async () => {
    const duplicate = Object.assign(new Error('duplicate'), { code: '23505' });
    const service = svc({
      list: vi.fn().mockResolvedValue([bank]),
      create: vi.fn().mockRejectedValue(duplicate),
    });
    await expectApiError(
      service.create('t1', { name: 'Bancolombia', isActive: true }),
      'CONFLICT',
      409,
    );
  });

  it('actualizar un banco inexistente responde 404', async () => {
    const service = svc({
      update: vi.fn().mockResolvedValue(null),
    });
    await expectApiError(
      service.update('t1', 'b1', { name: 'Nuevo', isActive: true }),
      'NOT_FOUND',
      404,
    );
  });

  it('no elimina un banco con abonos asociados', async () => {
    const service = svc({
      get: vi.fn().mockResolvedValue(bank),
      paymentCount: vi.fn().mockResolvedValue(2),
      delete: vi.fn(),
    });
    await expectApiError(service.delete('t1', 'b1'), 'CONFLICT', 409);
  });

  it('elimina un banco sin abonos y responde 404 si no existe', async () => {
    const deleteFn = vi.fn().mockResolvedValue(true);
    const service = svc({
      get: vi.fn().mockResolvedValue(bank),
      paymentCount: vi.fn().mockResolvedValue(0),
      accountCount: vi.fn().mockResolvedValue(0),
      delete: deleteFn,
    });
    await expect(service.delete('t1', 'b1')).resolves.toBeUndefined();
    expect(deleteFn).toHaveBeenCalledWith('t1', 'b1');

    const missing = svc({ get: vi.fn().mockResolvedValue(null) });
    await expectApiError(missing.delete('t1', 'b1'), 'NOT_FOUND', 404);
  });
});
