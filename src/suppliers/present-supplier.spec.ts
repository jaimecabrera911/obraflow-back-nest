import { describe, expect, it } from 'vitest';
import { presentSupplier } from './suppliers.controller.js';
import type { Supplier } from './suppliers.types.js';

describe('presentSupplier', () => {
  const base = { id: 'a', name: 'Maderas SAS' } as Supplier;

  it('devuelve el nombre comercial', () => {
    expect(presentSupplier({ ...base, tradeName: 'El Roble' }, false).tradeName).toBe(
      'El Roble',
    );
  });

  it('lo omite cuando no existe', () => {
    expect(presentSupplier({ ...base, tradeName: null }, false)).not.toHaveProperty(
      'tradeName',
    );
  });

  it('oculta los datos de pago a quien no gestiona proveedores', () => {
    const supplier = { ...base, bankInfo: 'Ahorros 123' };
    expect(presentSupplier(supplier, false)).not.toHaveProperty('bankInfo');
    expect(presentSupplier(supplier, true).bankInfo).toBe('Ahorros 123');
  });
});
