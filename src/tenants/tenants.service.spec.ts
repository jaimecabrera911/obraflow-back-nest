import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../common/http/api-error.js';
import type { DatabaseService } from '../database/database.service.js';
import { AuthContext } from '../security/auth-context.js';
import { TenantsRepository } from './tenants.repository.js';
import { TenantsService } from './tenants.service.js';
import { UpdateTenantSchema } from './tenants.schemas.js';
import { UpdateTenantProfileSchema, UploadLogoSchema, sniffLogoMime } from './tenant-profile.schemas.js';
import { JsonBodyPipe } from '../common/validation/json-body.pipe.js';

const EMPTY_PROFILE = {
  legalName: null, taxId: null, phone: null, email: null, website: null, address: null,
  department: null, city: null, tagline: null, brandColor: null, documentFooter: null,
  hasLogo: false, logoUpdatedAt: null,
};

const auth = new AuthContext('u1', 't1', 's1', 'r1', new Set());

function setup(queryImpl: (text: string, values?: unknown[]) => unknown) {
  const tx = { query: vi.fn(queryImpl) };
  const db = {
    query: vi.fn(queryImpl),
    transaction: vi.fn((fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
  };
  const repo = new TenantsRepository(db as unknown as DatabaseService);
  return { service: new TenantsService(repo), db, tx };
}

const tenantRow = (overrides: Record<string, unknown> = {}) => ({
  id: 't1',
  name: 'ACME',
  status: 'active',
  created_at: '2026-12-10 09:22:31.123456+00',
  role_name: 'owner',
  ...overrides,
});

async function errorOf(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (e) {
    return e as ApiError;
  }
  throw new Error('se esperaba un error');
}

describe('TenantsService (tenants_test.go)', () => {
  it('GetCurrentTenant devuelve el tenant con el rol y createdAt en ISO UTC', async () => {
    const { service, db } = setup(() => ({ rows: [tenantRow()] }));

    const cur = await service.getCurrentTenant(auth);

    expect(cur).toEqual({
      id: 't1',
      name: 'ACME',
      status: 'active',
      createdAt: '2026-12-10T09:22:31.123456Z',
      role: 'owner',
      profile: EMPTY_PROFILE,
    });
    expect(db.query.mock.calls[0][1]).toEqual(['t1', 'r1']);
  });

  it('UpdateCurrentTenant devuelve el nombre nuevo', async () => {
    const { service } = setup((text) => {
      if (text.includes('UPDATE tenants'))
        return {
          rows: [
            {
              id: 't1',
              name: 'ACME S.A.',
              status: 'active',
              created_at: '2026-12-10 09:22:31+00',
            },
          ],
        };
      if (text.includes('SELECT status'))
        return { rows: [{ status: 'active' }] };
      return { rows: [{ name: 'owner' }] };
    });

    const upd = await service.updateCurrentTenant(auth, 'ACME S.A.');

    expect(upd).toEqual({
      id: 't1',
      name: 'ACME S.A.',
      status: 'active',
      createdAt: '2026-12-10T09:22:31Z',
      role: 'owner',
      profile: EMPTY_PROFILE,
    });
  });

  it('GetCurrentTenant: tenant inexistente -> 404 NOT_FOUND "El tenant no existe"', async () => {
    const { service } = setup(() => ({ rows: [] }));

    const err = await errorOf(service.getCurrentTenant(auth));

    expect(err).toBeInstanceOf(ApiError);
    expect(err.getStatus()).toBe(404);
    expect(err.code).toBe('NOT_FOUND');
    expect(err.message).toBe('El tenant no existe');
  });

  it('GetCurrentTenant: tenant suspendido -> 403 TENANT_SUSPENDED', async () => {
    const { service } = setup(() => ({
      rows: [tenantRow({ status: 'suspended' })],
    }));

    const err = await errorOf(service.getCurrentTenant(auth));

    expect(err.getStatus()).toBe(403);
    expect(err.code).toBe('TENANT_SUSPENDED');
    expect(err.message).toBe('El tenant está suspendido');
  });

  it('GetCurrentTenant: sin rol encontrado -> role vacío', async () => {
    const { service } = setup(() => ({
      rows: [tenantRow({ role_name: null })],
    }));

    const cur = await service.getCurrentTenant(auth);

    expect(cur.role).toBe('');
  });

  it('UpdateCurrentTenant: suspendido -> 403 y sin UPDATE', async () => {
    const { service, tx } = setup(() => ({ rows: [{ status: 'suspended' }] }));

    const err = await errorOf(service.updateCurrentTenant(auth, 'Nuevo'));

    expect(err.code).toBe('TENANT_SUSPENDED');
    expect(err.getStatus()).toBe(403);
    expect(tx.query).toHaveBeenCalledTimes(1);
  });

  it('UpdateCurrentTenant: tenant inexistente -> 404 NOT_FOUND', async () => {
    const { service } = setup(() => ({ rows: [] }));

    const err = await errorOf(service.updateCurrentTenant(auth, 'Nuevo'));

    expect(err.getStatus()).toBe(404);
    expect(err.message).toBe('El tenant no existe');
  });

  it('UpdateCurrentTenant usa tenantId del token en el UPDATE', async () => {
    const { service, tx } = setup((text) => {
      if (text.includes('SELECT status'))
        return { rows: [{ status: 'active' }] };
      if (text.includes('UPDATE tenants'))
        return {
          rows: [
            { id: 't1', name: 'X', status: 'active', created_at: '2026-01-01' },
          ],
        };
      return { rows: [] };
    });

    await service.updateCurrentTenant(auth, 'X');

    const updateCall = tx.query.mock.calls.find(([text]) =>
      String(text).includes('UPDATE tenants'),
    );
    expect(updateCall?.[1]).toEqual(['X', 't1']);
  });
});

describe('UpdateTenantSchema (updateCurrent)', () => {
  const pipe = new JsonBodyPipe(UpdateTenantSchema);

  function issuesOf(body: unknown) {
    try {
      pipe.transform(body);
    } catch (e) {
      return (e as ApiError).details;
    }
    return undefined;
  }

  it.each([
    ['vacío', { name: '' }, 'El nombre debe tener al menos 2 caracteres'],
    [
      'solo espacios',
      { name: '   ' },
      'El nombre debe tener al menos 2 caracteres',
    ],
    [
      'un carácter',
      { name: 'A' },
      'El nombre debe tener al menos 2 caracteres',
    ],
    ['ausente', {}, 'El nombre debe tener al menos 2 caracteres'],
    ['null', { name: null }, 'El nombre debe tener al menos 2 caracteres'],
    [
      '121 caracteres',
      { name: 'a'.repeat(121) },
      'El nombre no puede superar 120 caracteres',
    ],
  ])('rechaza nombre %s con 400 VALIDATION_ERROR', (_label, body, message) => {
    expect(issuesOf(body)).toEqual([{ path: 'name', message }]);
  });

  it('acepta 120 caracteres y 2 caracteres tras trim', () => {
    expect(pipe.transform({ name: 'a'.repeat(120) })).toEqual({
      name: 'a'.repeat(120),
    });
    expect(pipe.transform({ name: '  Ac  ' })).toEqual({ name: 'Ac' });
  });

  it('cuenta caracteres (runas), no unidades UTF-16', () => {
    // Dos emojis son 2 runas pero 4 unidades UTF-16: deben pasar el mínimo de 2.
    expect(pipe.transform({ name: '😀😀' })).toEqual({ name: '😀😀' });
  });

  it('tipo incorrecto en name -> un único "JSON inválido" con path "" (DecodeJSON de Go)', () => {
    expect(issuesOf({ name: 12 })).toEqual([
      { path: '', message: 'JSON inválido' },
    ]);
    expect(issuesOf({ name: ['ACME'] })).toEqual([
      { path: '', message: 'JSON inválido' },
    ]);
    expect(issuesOf(['ACME'])).toEqual([
      { path: '', message: 'JSON inválido' },
    ]);
  });

  it('ignora campos desconocidos (DecodeJSON no estricto)', () => {
    expect(pipe.transform({ name: 'ACME', other: 1 })).toEqual({
      name: 'ACME',
    });
  });
});

describe('perfil de empresa', () => {
  const pipe = new JsonBodyPipe(UpdateTenantProfileSchema);

  it('normaliza: vacío borra (null), ausente no cambia, web sin esquema recibe https', () => {
    const out = pipe.transform({ phone: ' 300 123 4567 ', city: '', website: 'acme.co' });
    expect(out.phone).toBe('300 123 4567');
    expect(out.city).toBeNull();
    expect(out.website).toBe('https://acme.co');
    expect(out.email).toBeUndefined();
  });

  it('rechaza correo, color, web y claves desconocidas inválidos', () => {
    expect(() => pipe.transform({ email: 'no-es-correo' })).toThrow();
    expect(() => pipe.transform({ brandColor: 'rojo' })).toThrow();
    expect(() => pipe.transform({ website: 'javascript:alert(1)' })).toThrow();
    expect(() => pipe.transform({ tenantId: 'otro' })).toThrow();
  });

  it('updateProfile solo actualiza las claves presentes y acota por tenant', async () => {
    const { service, db } = setup((text) => {
      if (text.includes('UPDATE tenants')) return { rowCount: 1, rows: [] };
      return { rows: [tenantRow({ phone: '300', has_logo: false })] };
    });
    const res = await service.updateProfile(auth, { phone: '300', city: null });
    const call = db.query.mock.calls.find((c) => String(c[0]).includes('UPDATE tenants'));
    expect(String(call?.[0])).toContain('phone = $1');
    expect(String(call?.[0])).toContain('city = $2');
    expect(String(call?.[0])).not.toContain('email');
    expect(call?.[1]).toEqual(['300', null, 't1']);
    expect(res.profile.phone).toBe('300');
  });

  it('logo: valida tipo real del binario y tamaño', async () => {
    const { service } = setup(() => ({ rows: [tenantRow()] }));
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(20)]);
    expect(sniffLogoMime(png)).toBe('image/png');
    const body = UploadLogoSchema.parse({ contentType: 'image/png', dataBase64: png.toString('base64') });
    await expect(service.uploadLogo(auth, body)).resolves.toBeDefined();
    await expect(
      service.uploadLogo(auth, { contentType: 'image/png', dataBase64: Buffer.from('<svg onload=x>').toString('base64') }),
    ).rejects.toBeInstanceOf(ApiError);
    const big = Buffer.concat([png, Buffer.alloc(1024 * 1024)]);
    await expect(
      service.uploadLogo(auth, { contentType: 'image/png', dataBase64: big.toString('base64') }),
    ).rejects.toBeInstanceOf(ApiError);
  });
});
