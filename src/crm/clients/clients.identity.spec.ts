import { describe, expect, it } from 'vitest';
import { resolveIdentity, type ClientIdentity } from './clients.identity.js';

const person: ClientIdentity = { clientType: 'person', firstName: 'Ana', lastName: 'Gómez', name: 'Ana Gómez' };

describe('resolveIdentity', () => {
  it('empresa: la razón social es el nombre y se limpian nombres/apellidos', () => {
    expect(resolveIdentity({ clientType: 'company', name: ' Constructora Andina SAS ', firstName: 'x' })).toEqual({
      clientType: 'company', firstName: null, lastName: null, name: 'Constructora Andina SAS',
    });
  });
  it('empresa sin razón social falla', () => {
    expect(() => resolveIdentity({ clientType: 'company' })).toThrow('razón social');
  });
  it('persona: deriva el nombre de nombres + apellidos', () => {
    expect(resolveIdentity({ firstName: ' Juan Andrés ', lastName: 'Pérez' })).toMatchObject({ clientType: 'person', name: 'Juan Andrés Pérez' });
  });
  it('persona con solo nombres o solo apellidos falla', () => {
    expect(() => resolveIdentity({ firstName: 'Juan' })).toThrow('apellidos');
    expect(() => resolveIdentity({ lastName: 'Pérez' })).toThrow('apellidos');
  });
  it('persona sin nombres separados conserva su name (consumidores antiguos)', () => {
    expect(resolveIdentity({ name: 'Carolina Restrepo' })).toEqual({ clientType: 'person', firstName: null, lastName: null, name: 'Carolina Restrepo' });
  });
  it('PATCH completa con lo actual', () => {
    expect(resolveIdentity({ lastName: 'Ruiz' }, person)).toMatchObject({ firstName: 'Ana', lastName: 'Ruiz', name: 'Ana Ruiz' });
  });
  it('PATCH de persona a empresa usa el name enviado', () => {
    expect(resolveIdentity({ clientType: 'company', name: 'Ana Gómez SAS' }, person)).toMatchObject({ clientType: 'company', firstName: null, name: 'Ana Gómez SAS' });
  });
});
