import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../common/http/api-error.js';
import type { DatabaseService } from '../../database/database.service.js';
import { LocationsService } from '../../locations/locations.service.js';
import { ClientsRepository } from './clients.repository.js';
import { ClientsService } from './clients.service.js';

const TENANT = 't-1';
const CLIENT_ID = '11111111-2222-4333-8444-555555555555';
const CONTACT_ID = '66666666-7777-4888-8999-aaaaaaaaaaaa';
const BRANCH_ID = 'a1d2c3b4-5e6f-4a7b-8c9d-0e1f2a3b4c5d';

const clientRow = {
  id: CLIENT_ID,
  branch_id: BRANCH_ID,
  name: 'Altavista S.A.',
  tax_id: '901.234.567-8',
  email: 'contacto@altavista.com',
  phone: null,
  address: null,
  city: 'Bogotá',
  notes: null,
  status: 'active',
  created_at: '2026-11-23 10:00:00.5+00',
  updated_at: '2026-11-23 10:00:00+00',
  branch_ref_id: BRANCH_ID,
  branch_name: 'Casa Matriz',
  branch_code: 'MATRIZ',
  deals_count: 0,
};

/** DatabaseService con query y transaction mockeados. tx.query es la misma función que query dentro de la transacción. */
function setup() {
  const tx = { query: vi.fn() };
  const query = vi.fn();
  const db = {
    query,
    transaction: vi.fn(async (fn: (t: typeof tx) => Promise<unknown>) =>
      fn(tx),
    ),
  };
   const repo = new ClientsRepository(db as unknown as DatabaseService);
   const locations = {
     ensureCityBelongsToDepartment: vi.fn().mockResolvedValue(undefined),
   } as unknown as LocationsService;
   const service = new ClientsService(repo, locations);
   return { service, query, tx, locations };
}

async function errorOf(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (e) {
    return e as ApiError;
  }
  throw new Error('se esperaba un error');
}

describe('ClientsService', () => {
  it('sin branchId asigna la sucursal por defecto del tenant', async () => {
    const { service, query, tx } = setup();
    query.mockResolvedValueOnce({
      rows: [{ id: BRANCH_ID, status: 'active' }],
    }); // default branch
    query.mockResolvedValueOnce({ rows: [clientRow] }); // findClientById
    query.mockResolvedValueOnce({ rows: [] }); // contacts
    tx.query.mockResolvedValueOnce({ rows: [{ id: CLIENT_ID }] }); // insert client

    const created = await service.createClient(TENANT, {
      name: 'Altavista S.A.',
      contacts: [],
    });

    expect(query.mock.calls[0][0]).toContain('is_default = true');
    expect(tx.query.mock.calls[0][1]).toContain(BRANCH_ID);
    expect(created.id).toBe(CLIENT_ID);
    expect(created.branch).toEqual({
      id: BRANCH_ID,
      name: 'Casa Matriz',
      code: 'MATRIZ',
    });
    expect(created.contacts).toEqual([]);
  });

  it('valida que la ciudad pertenezca al departamento al crear un cliente', async () => {
    const { service, query, tx, locations } = setup();
    query.mockResolvedValueOnce({ rows: [{ id: BRANCH_ID, status: 'active' }] });
    tx.query.mockResolvedValueOnce({ rows: [{ id: CLIENT_ID }] });
    query.mockResolvedValueOnce({ rows: [clientRow] });
    query.mockResolvedValueOnce({ rows: [] });

    await service.createClient(TENANT, {
      name: 'Altavista',
      departmentId: '11111111-1111-4111-8111-111111111111',
      cityId: '22222222-2222-4222-8222-222222222222',
      contacts: [],
    });

    expect(locations.ensureCityBelongsToDepartment).toHaveBeenCalledWith(
      '11111111-1111-4111-8111-111111111111',
      '22222222-2222-4222-8222-222222222222',
    );
  });

  it('con branchId inactiva responde 400 BRANCH_INACTIVE', async () => {
    const { service, query } = setup();
    query.mockResolvedValueOnce({
      rows: [{ id: BRANCH_ID, status: 'inactive' }],
    });

    const error = await errorOf(
      service.createClient(TENANT, {
        branchId: BRANCH_ID,
        name: 'Altavista',
        contacts: [],
      }),
    );
    expect(error.getStatus()).toBe(400);
    expect(error.code).toBe('BRANCH_INACTIVE');
    expect(error.message).toBe('La sucursal está inactiva');
  });

  it('con una sucursal que no existe en el tenant responde 400 "La sucursal no existe"', async () => {
    const { service, query } = setup();
    query.mockResolvedValueOnce({ rows: [] });

    const error = await errorOf(
      service.createClient(TENANT, {
        branchId: BRANCH_ID,
        name: 'Altavista',
        contacts: [],
      }),
    );
    expect(error.getStatus()).toBe(400);
    expect(error.code).toBe('VALIDATION_ERROR');
    expect(error.message).toBe('La sucursal no existe');
  });

  it('taxId ya usado en el tenant responde 409 TAX_ID_ALREADY_EXISTS', async () => {
    const { service, query, tx } = setup();
    query.mockResolvedValueOnce({
      rows: [{ id: BRANCH_ID, status: 'active' }],
    });
    tx.query.mockRejectedValueOnce(
      Object.assign(new Error('duplicate'), { code: '23505' }),
    );

    const error = await errorOf(
      service.createClient(TENANT, {
        name: 'Altavista',
        taxId: '901',
        contacts: [],
      }),
    );
    expect(error.getStatus()).toBe(409);
    expect(error.code).toBe('TAX_ID_ALREADY_EXISTS');
    expect(error.message).toBe(
      'Ya existe un cliente activo con ese identificador fiscal',
    );
  });

  it('cliente de otro tenant o inexistente responde 404 NOT_FOUND', async () => {
    const { service, query } = setup();
    query.mockResolvedValueOnce({ rows: [] });

    const error = await errorOf(service.getClientById('t-2', CLIENT_ID));
    expect(error.getStatus()).toBe(404);
    expect(error.message).toBe('El cliente no existe');
    expect(query.mock.calls[0][1]).toEqual([CLIENT_ID, 't-2']);
  });

  it('PATCH con branchId de otra sucursal activa la resuelve y guarda su id', async () => {
    const { service, query } = setup();
    query.mockResolvedValueOnce({ rows: [clientRow] }); // findClientById
    query.mockResolvedValueOnce({
      rows: [{ id: BRANCH_ID, status: 'active' }],
    }); // findBranchForTenant
    query.mockResolvedValueOnce({ rows: [] }); // UPDATE
    query.mockResolvedValueOnce({ rows: [clientRow] }); // findClientById tras actualizar
    query.mockResolvedValueOnce({ rows: [] }); // contacts

    await service.updateClient(TENANT, CLIENT_ID, {
      branchId: BRANCH_ID,
      taxId: null,
    });

    const updateCall = query.mock.calls[2];
    expect(updateCall[0]).toContain('branch_id = $');
    expect(updateCall[0]).toContain('tax_id = $');
    expect(updateCall[1]).toContain(BRANCH_ID);
    expect(updateCall[1]).toContain(null);
  });

  it('agregar un contacto principal desmarca el anterior antes de insertar', async () => {
    const { service, query, tx } = setup();
    query.mockResolvedValueOnce({ rows: [clientRow] });
    tx.query.mockResolvedValueOnce({ rows: [] }); // unset previous primary
    tx.query.mockResolvedValueOnce({
      rows: [
        {
          id: CONTACT_ID,
          client_id: CLIENT_ID,
          name: 'Carlos Mendoza',
          job_title: null,
          email: null,
          phone: null,
          is_primary: true,
          created_at: '2026-12-10 09:22:31.123456+00',
          updated_at: '2026-12-10 09:22:31.123456+00',
        },
      ],
    });

    const contact = await service.addContact(TENANT, CLIENT_ID, {
      name: 'Carlos Mendoza',
      isPrimary: true,
    });

    expect(tx.query.mock.calls[0][0]).toContain('SET is_primary = false');
    expect(tx.query.mock.calls[0][1]?.[1]).toBe(CLIENT_ID);
    expect(tx.query.mock.calls[1][0]).toContain('INSERT INTO crm_contacts');
    expect(contact.isPrimary).toBe(true);
    expect(contact.createdAt).toBe('2026-12-10T09:22:31.123456Z');
  });

  it('agregar un contacto no principal no toca al principal anterior', async () => {
    const { service, query, tx } = setup();
    query.mockResolvedValueOnce({ rows: [clientRow] });
    tx.query.mockResolvedValueOnce({
      rows: [
        {
          id: CONTACT_ID,
          client_id: CLIENT_ID,
          name: 'Ana',
          job_title: null,
          email: null,
          phone: null,
          is_primary: false,
          created_at: '2026-12-10 09:22:31+00',
          updated_at: '2026-12-10 09:22:31+00',
        },
      ],
    });

    await service.addContact(TENANT, CLIENT_ID, {
      name: 'Ana',
      isPrimary: false,
    });

    expect(tx.query).toHaveBeenCalledTimes(1);
    expect(tx.query.mock.calls[0][0]).toContain('INSERT INTO crm_contacts');
  });

  it('borrar un contacto que no es del cliente responde 404 "El contacto no existe"', async () => {
    const { service, query } = setup();
    query.mockResolvedValueOnce({ rows: [clientRow] });
    query.mockResolvedValueOnce({ rowCount: 0, rows: [] });

    const error = await errorOf(
      service.deleteContact(TENANT, CLIENT_ID, CONTACT_ID),
    );
    expect(error.getStatus()).toBe(404);
    expect(error.message).toBe('El contacto no existe');
  });

  it('listado: el contacto principal va por cliente y los sin principal reciben null', async () => {
    const { service, query } = setup();
    // Orden de consultas: count, filas, principales.
    query.mockResolvedValueOnce({ rows: [{ count: 2 }] });
    query.mockResolvedValueOnce({
      rows: [
        { ...clientRow, deals_count: 3 },
        { ...clientRow, id: 'otro-id', name: 'Zeta' },
      ],
    });
    query.mockResolvedValueOnce({
      rows: [
        {
          id: CONTACT_ID,
          client_id: CLIENT_ID,
          name: 'Carlos',
          job_title: 'Director',
          email: null,
          phone: null,
          is_primary: true,
          created_at: '2026-12-10 09:22:31+00',
          updated_at: '2026-12-10 09:22:31+00',
        },
      ],
    });

    const result = await service.listClients(TENANT, {
      search: '',
      page: 1,
      limit: 20,
    });

    expect(result.meta).toEqual({
      page: 1,
      limit: 20,
      total: 2,
      totalPages: 1,
    });
    expect(result.data[0].primaryContact?.name).toBe('Carlos');
    expect(result.data[0].dealsCount).toBe(3);
    expect(result.data[1].primaryContact).toBeNull();
  });

  it('listado vacío devuelve data como array', async () => {
    const { service, query } = setup();
    query.mockResolvedValueOnce({ rows: [{ count: 0 }] });
    query.mockResolvedValueOnce({ rows: [] });

    const result = await service.listClients(TENANT, {
      search: '',
      page: 1,
      limit: 20,
    });
    expect(result.data).toEqual([]);
    expect(result.meta.totalPages).toBe(0);
    // Sin ids no se consulta el principal.
    expect(query).toHaveBeenCalledTimes(2);
  });
});
