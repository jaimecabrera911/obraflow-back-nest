import { describe, expect, it } from 'vitest';
import {
  ContactSchema,
  CreateClientSchema,
  ListClientsQuerySchema,
  UpdateClientSchema,
} from './clients.schemas.js';

const BRANCH_ID = 'A1D2C3B4-5E6F-4A7B-8C9D-0E1F2A3B4C5D';
const SIN_CAMPOS = 'Debe enviar al menos un campo para actualizar';

/** Pares [path, message] de un safeParse fallido, con el path unido por puntos como el pipe. */
function issuesOf(result: {
  success: boolean;
  error?: {
    issues: ReadonlyArray<{ path: PropertyKey[]; message: string }>;
  };
}) {
  if (result.success) return [];
  return result.error!.issues.map((i) => [
    i.path.map(String).join('.'),
    i.message,
  ]);
}

describe('CreateClientSchema (HU-017, POST /crm/clients)', () => {
  it('reúne los issues en el orden de Go: nombre, contactos y luego principal duplicado', () => {
    const result = CreateClientSchema.safeParse({
      name: 'A',
      contacts: [
        { name: 'B', isPrimary: true },
        { name: 'C', isPrimary: true },
      ],
    });
    expect(issuesOf(result)).toEqual([
      ['name', 'El nombre debe tener entre 2 y 150 caracteres'],
      [
        'contacts.0.name',
        'El nombre del contacto debe tener entre 2 y 120 caracteres',
      ],
      [
        'contacts.1.name',
        'El nombre del contacto debe tener entre 2 y 120 caracteres',
      ],
      ['contacts', 'Solo un contacto puede ser principal'],
    ]);
  });

  it('nombre ausente o null cuenta como vacío (como string sin puntero en Go)', () => {
    expect(issuesOf(CreateClientSchema.safeParse({}))).toEqual([
      ['name', 'El nombre debe tener entre 2 y 150 caracteres'],
    ]);
    expect(issuesOf(CreateClientSchema.safeParse({ name: null }))).toEqual([
      ['name', 'El nombre debe tener entre 2 y 150 caracteres'],
    ]);
  });

  it('cuenta la longitud en runas y recorta espacios', () => {
    const ok = CreateClientSchema.parse({ name: '  Ñu  ' });
    expect(ok.name).toBe('Ñu');
    const tooLong = issuesOf(
      CreateClientSchema.safeParse({ name: '😀'.repeat(151) }),
    );
    expect(tooLong).toEqual([
      ['name', 'El nombre debe tener entre 2 y 150 caracteres'],
    ]);
  });

  it('normaliza el correo: vacío = null, si no minúsculas y validado', () => {
    expect(
      CreateClientSchema.parse({ name: 'Ana', email: '  ANA@Acme.COM ' }).email,
    ).toBe('ana@acme.com');
    expect(
      CreateClientSchema.parse({ name: 'Ana', email: '   ' }).email,
    ).toBeNull();
    expect(
      issuesOf(
        CreateClientSchema.safeParse({ name: 'Ana', email: 'no-es-correo' }),
      ),
    ).toEqual([['email', 'El correo electrónico no es válido']]);
  });

  it('branchId debe ser UUID y se devuelve en forma canónica', () => {
    expect(
      CreateClientSchema.parse({ name: 'Ana', branchId: BRANCH_ID }).branchId,
    ).toBe('a1d2c3b4-5e6f-4a7b-8c9d-0e1f2a3b4c5d');
    expect(
      issuesOf(CreateClientSchema.safeParse({ name: 'Ana', branchId: 'x' })),
    ).toEqual([['branchId', 'El ID de la sucursal debe ser un UUID válido']]);
  });

  it('contacts null o ausente = lista vacía, nunca null', () => {
    expect(
      CreateClientSchema.parse({ name: 'Ana', contacts: null }).contacts,
    ).toEqual([]);
    expect(CreateClientSchema.parse({ name: 'Ana' }).contacts).toEqual([]);
  });

  it('límites de taxId, phone, address, city y notes', () => {
    const result = CreateClientSchema.safeParse({
      name: 'Ana',
      taxId: 'x'.repeat(31),
      phone: 'x'.repeat(31),
      address: 'x'.repeat(256),
      city: 'x'.repeat(101),
      notes: 'x'.repeat(2001),
    });
    expect(issuesOf(result)).toEqual([
      ['taxId', 'El identificador fiscal no puede superar 30 caracteres'],
      ['phone', 'El teléfono no puede superar 30 caracteres'],
      ['address', 'La dirección no puede superar 255 caracteres'],
      ['city', 'La ciudad no puede superar 100 caracteres'],
      ['notes', 'Las notas no pueden superar 2000 caracteres'],
    ]);
  });
});

describe('ContactSchema (POST /clients/:id/contacts)', () => {
  it('isPrimary ausente es false y los opcionales ausentes quedan undefined', () => {
    const parsed = ContactSchema.parse({ name: 'Carlos' });
    expect(parsed.isPrimary).toBe(false);
    expect(parsed.email).toBeUndefined();
  });

  it('valida nombre, cargo, correo y teléfono en ese orden', () => {
    const result = ContactSchema.safeParse({
      name: 'C',
      jobTitle: 'x'.repeat(121),
      email: 'malo',
      phone: 'x'.repeat(31),
    });
    expect(issuesOf(result).map(([path]) => path)).toEqual([
      'name',
      'jobTitle',
      'email',
      'phone',
    ]);
  });
});

describe('UpdateClientSchema (PATCH /crm/clients/:id)', () => {
  it('sin ningún campo: único issue "Debe enviar al menos un campo" con path vacío', () => {
    expect(issuesOf(UpdateClientSchema.safeParse({}))).toEqual([
      ['', SIN_CAMPOS],
    ]);
  });

  it('branchId o name con null cuentan como ausentes (punteros en Go)', () => {
    expect(
      issuesOf(UpdateClientSchema.safeParse({ branchId: null, name: null })),
    ).toEqual([['', SIN_CAMPOS]]);
  });

  it('taxId con null sí cuenta como enviado y significa poner NULL', () => {
    const parsed = UpdateClientSchema.parse({ taxId: null });
    expect(parsed.taxId).toBeNull();
    expect(parsed.name).toBeUndefined();
  });

  it('un campo inválido no añade el issue de "al menos un campo"', () => {
    expect(issuesOf(UpdateClientSchema.safeParse({ branchId: 'mal' }))).toEqual(
      [['branchId', 'El ID de la sucursal debe ser un UUID válido']],
    );
  });
});

describe('ListClientsQuerySchema (GET /crm/clients)', () => {
  it('valores por defecto: page 1, limit 20, search vacío', () => {
    expect(ListClientsQuerySchema.parse({})).toEqual({
      branchId: undefined,
      status: undefined,
      search: '',
      page: 1,
      limit: 20,
    });
  });

  it('issues en el orden de Go: branchId, status, search, page, limit', () => {
    const result = ListClientsQuerySchema.safeParse({
      branchId: 'nope',
      status: 'deleted',
      search: 'x'.repeat(101),
      page: '0',
      limit: '101',
    });
    expect(issuesOf(result).map(([path]) => path)).toEqual([
      'branchId',
      'status',
      'search',
      'page',
      'limit',
    ]);
  });

  it('status acepta active o archived, y el resto de valores falla', () => {
    expect(ListClientsQuerySchema.parse({ status: 'archived' }).status).toBe(
      'archived',
    );
    expect(
      issuesOf(ListClientsQuerySchema.safeParse({ status: 'x' }))[0],
    ).toEqual(['status', "El estado debe ser 'active' o 'archived'"]);
  });

  it('page y limit rechazan no enteros y límites fuera de rango', () => {
    expect(issuesOf(ListClientsQuerySchema.safeParse({ page: '1.5' }))).toEqual(
      [['page', 'La página debe ser un entero positivo']],
    );
    expect(issuesOf(ListClientsQuerySchema.safeParse({ limit: '0' }))).toEqual([
      ['limit', 'El límite debe estar entre 1 y 100'],
    ]);
  });

  it('search se recorta y cuenta en runas', () => {
    expect(ListClientsQuerySchema.parse({ search: '  Alta  ' }).search).toBe(
      'Alta',
    );
  });
});
