import { describe, expect, it } from 'vitest';
import {
  CreateTenantBody,
  ListTenantsQuerySchema,
} from './platform.schemas.js';

// Mensajes y paths de internal/platform/platform.go (listTenants y createTenant).

function messagesOf(result: {
  success: boolean;
  error?: { issues: { path: PropertyKey[]; message: string }[] };
}) {
  return result.success
    ? []
    : (result.error?.issues ?? []).map((i) => [String(i.path[0]), i.message]);
}

describe('ListTenantsQuerySchema', () => {
  it('usa valores por defecto: página 1, límite 20, sin filtros', () => {
    expect(ListTenantsQuerySchema.parse({})).toEqual({
      status: undefined,
      search: '',
      page: 1,
      limit: 20,
    });
  });

  it('valida en orden status, search, page, limit con los mensajes de Go', () => {
    const result = ListTenantsQuerySchema.safeParse({
      status: 'otro',
      search: 'x'.repeat(101),
      page: '0',
      limit: '101',
    });
    expect(messagesOf(result)).toEqual([
      ['status', 'El estado debe ser active o suspended'],
      ['search', 'El término de búsqueda no puede superar 100 caracteres'],
      ['page', 'La página debe ser un entero positivo'],
      ['limit', 'El límite debe estar entre 1 y 100'],
    ]);
  });

  it('toma el primer valor cuando el parámetro se repite', () => {
    expect(
      ListTenantsQuerySchema.parse({
        status: ['suspended', 'active'],
        page: ['2'],
      }),
    ).toMatchObject({ status: 'suspended', page: 2 });
  });
});

describe('CreateTenantBody', () => {
  it('rechaza nombres de menos de 2 y más de 120 caracteres', () => {
    expect(
      messagesOf(
        CreateTenantBody.safeParse({ name: ' A ', ownerEmail: 'o@b.com' }),
      ),
    ).toEqual([['name', 'El nombre debe tener al menos 2 caracteres']]);
    expect(
      messagesOf(
        CreateTenantBody.safeParse({
          name: 'x'.repeat(121),
          ownerEmail: 'o@b.com',
        }),
      ),
    ).toEqual([['name', 'El nombre no puede superar 120 caracteres']]);
  });

  it('devuelve name y ownerEmail con sus mensajes en el orden de Go', () => {
    expect(
      messagesOf(CreateTenantBody.safeParse({ name: 'A', ownerEmail: 'mal' })),
    ).toEqual([
      ['name', 'El nombre debe tener al menos 2 caracteres'],
      ['ownerEmail', 'Email inválido'],
    ]);
  });
});
