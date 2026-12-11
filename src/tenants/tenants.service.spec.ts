import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../common/http/api-error.js';
import type { DatabaseService } from '../database/database.service.js';
import { AuthContext } from '../security/auth-context.js';
import { TenantsRepository } from './tenants.repository.js';
import { TenantsService } from './tenants.service.js';
import { UpdateTenantSchema } from './tenants.schemas.js';
import { JsonBodyPipe } from '../common/validation/json-body.pipe.js';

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
