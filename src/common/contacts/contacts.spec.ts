import { describe, expect, it, vi } from 'vitest';
import { CreateClientSchema, UpdateClientSchema } from '../../crm/clients/clients.schemas.js';
import { SaveSupplierBody } from '../../suppliers/suppliers.schemas.js';
import { replaceContacts } from './replace-contacts.js';

const KEPT = '11111111-1111-4111-8111-111111111111';
const GONE = '22222222-2222-4222-8222-222222222222';
const OTHER = '33333333-3333-4333-8333-333333333333';

function fakeTx() {
  const calls: [string, unknown[]][] = [];
  const query = vi.fn(async (sql: string, params: unknown[] = []) => {
    calls.push([sql, params]);
    return { rows: sql.startsWith('SELECT id') ? [{ id: KEPT }, { id: GONE }] : [] };
  });
  return { tx: { query } as never, calls };
}

describe('Contactos: reemplazo de la lista', () => {
  it('actualiza los que siguen, borra los que faltan e inserta los nuevos', async () => {
    const { tx, calls } = fakeTx();
    await replaceContacts(tx, 'supplier', 's1', [
      { id: KEPT, name: 'Ana', isPrimary: true, address: 'Cra 1' },
      { name: 'Bea', isPrimary: false },
    ]);
    expect(calls[1]).toEqual(['DELETE FROM supplier_contacts WHERE supplier_id = $1 AND id <> ALL($2::uuid[])', ['s1', [KEPT]]]);
    expect(calls[2][0]).toContain('SET is_primary = false');
    expect(calls[3][0]).toContain('UPDATE supplier_contacts SET name');
    expect(calls[3][1]).toEqual(['s1', KEPT, 'Ana', null, null, null, 'Cra 1', true]);
    expect(calls[4][0]).toContain('INSERT INTO supplier_contacts');
  });

  it.each([[[OTHER]], [[KEPT, KEPT]]])('rechaza ids ajenos o repetidos sin escribir', async (ids) => {
    const { tx, calls } = fakeTx();
    const contacts = ids.map((id) => ({ id, name: 'Ana', isPrimary: false }));
    await expect(replaceContacts(tx, 'client', 'c1', contacts)).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(calls).toHaveLength(1);
  });
});

describe('Contactos: validación', () => {
  const contact = (over: object = {}) => ({ name: 'Ana', ...over });

  it('máximo 20 y un solo principal, en clientes y proveedores', () => {
    for (const contacts of [Array.from({ length: 21 }, () => contact()), [contact({ isPrimary: true }), contact({ isPrimary: true })]]) {
      expect(CreateClientSchema.safeParse({ name: 'Acme', contacts }).success).toBe(false);
      expect(UpdateClientSchema.safeParse({ contacts }).success).toBe(false);
      expect(SaveSupplierBody.safeParse({ name: 'Acme', contacts }).success).toBe(false);
    }
  });

  it('omitido no toca; vacío borra todos; admite dirección', () => {
    expect((UpdateClientSchema.parse({ notes: 'x' }) as { contacts?: unknown }).contacts).toBeUndefined();
    expect(UpdateClientSchema.parse({ contacts: [] })).toMatchObject({ contacts: [] });
    expect(SaveSupplierBody.parse({ name: 'Acme' }).contacts).toBeUndefined();
    expect(SaveSupplierBody.parse({ name: 'Acme', contacts: [contact({ address: ' Cra 1 ' })] }).contacts?.[0].address).toBe('Cra 1');
  });
});
