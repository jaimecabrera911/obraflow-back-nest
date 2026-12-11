import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import {
  ChangePasswordSchema,
  LoginSchema,
  RefreshSchema,
  RegisterSchema,
  SwitchTenantSchema,
  UpdateProfileSchema,
} from './auth.schemas.js';

/** Issues en el formato del envelope Go: path con puntos, mensaje literal. */
function issuesOf(schema: z.ZodType, input: unknown) {
  const result = schema.safeParse(input);
  if (result.success) throw new Error('se esperaban issues');
  return result.error.issues.map((i) => ({
    path: i.path.join('.'),
    message: i.message,
  }));
}

const VALID_REGISTER = {
  name: 'Ana Pérez',
  email: 'ana@acme.com',
  password: 'obraflow-2026-segura',
  tenantName: 'ACME Construcciones',
};

describe('RegisterSchema', () => {
  it('normaliza nombre y email, y acepta datos válidos', () => {
    const parsed = RegisterSchema.parse({
      ...VALID_REGISTER,
      name: '  Ana Pérez  ',
      email: '  Ana@ACME.com ',
    });
    expect(parsed.name).toBe('Ana Pérez');
    expect(parsed.email).toBe('ana@acme.com');
  });

  it('reporta todos los fallos en el orden de Go con los mensajes en español', () => {
    expect(
      issuesOf(RegisterSchema, {
        name: 'A',
        email: 'no-es-email',
        password: 'corta',
        tenantName: ' ',
      }),
    ).toEqual([
      { path: 'name', message: 'El nombre debe tener al menos 2 caracteres' },
      { path: 'email', message: 'Email inválido' },
      {
        path: 'password',
        message: 'La contraseña debe tener al menos 12 caracteres',
      },
      {
        path: 'tenantName',
        message: 'El nombre del tenant debe tener al menos 2 caracteres',
      },
    ]);
  });

  it('contraseña común: mensaje de política común', () => {
    expect(
      issuesOf(RegisterSchema, { ...VALID_REGISTER, password: 'Welcome12345' }),
    ).toEqual([
      { path: 'password', message: 'La contraseña es demasiado común' },
    ]);
  });

  it('cuenta caracteres de nombre, no bytes (120 máximo)', () => {
    expect(
      RegisterSchema.safeParse({ ...VALID_REGISTER, name: 'ñ'.repeat(120) })
        .success,
    ).toBe(true);
    expect(
      issuesOf(RegisterSchema, { ...VALID_REGISTER, name: 'ñ'.repeat(121) }),
    ).toEqual([
      { path: 'name', message: 'El nombre debe tener al menos 2 caracteres' },
    ]);
  });
});

describe('LoginSchema', () => {
  it('contraseña vacía: "La contraseña es obligatoria"; email inválido: "Email inválido"', () => {
    expect(issuesOf(LoginSchema, { email: 'x', password: '' })).toEqual([
      { path: 'email', message: 'Email inválido' },
      { path: 'password', message: 'La contraseña es obligatoria' },
    ]);
  });

  it('no aplica la política de contraseña al iniciar sesión', () => {
    expect(
      LoginSchema.parse({ email: 'ana@acme.com', password: 'x' }).password,
    ).toBe('x');
  });
});

describe('RefreshSchema', () => {
  it('token ausente: "El refresh token es obligatorio"', () => {
    expect(issuesOf(RefreshSchema, {})).toEqual([
      { path: 'refreshToken', message: 'El refresh token es obligatorio' },
    ]);
  });
});

describe('SwitchTenantSchema', () => {
  it('UUID inválido: issue en tenantId con el mensaje de Go', () => {
    expect(issuesOf(SwitchTenantSchema, { tenantId: 'no-uuid' })).toEqual([
      { path: 'tenantId', message: 'ID de tenant inválido' },
    ]);
  });

  it('UUID válido se devuelve en minúsculas y con guiones', () => {
    expect(
      SwitchTenantSchema.parse({
        tenantId: '0F1E2D3C-4B5A-6978-8796-A5B4C3D2E1F0',
      }).tenantId,
    ).toBe('0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0');
  });
});

describe('UpdateProfileSchema', () => {
  it('campo desconocido: JSON inválido en la raíz (DisallowUnknownFields de Go)', () => {
    expect(
      issuesOf(UpdateProfileSchema, { name: 'Ana', email: 'x@y.com' }),
    ).toEqual([{ path: '', message: 'JSON inválido' }]);
  });

  it('nombre de 1 carácter y de más de 120 tienen mensajes distintos', () => {
    expect(issuesOf(UpdateProfileSchema, { name: 'A' })).toEqual([
      { path: 'name', message: 'El nombre debe tener al menos 2 caracteres' },
    ]);
    expect(issuesOf(UpdateProfileSchema, { name: 'a'.repeat(121) })).toEqual([
      { path: 'name', message: 'El nombre no puede superar 120 caracteres' },
    ]);
  });
});

describe('ChangePasswordSchema', () => {
  it('currentPassword vacía y newPassword débil, en ese orden', () => {
    expect(
      issuesOf(ChangePasswordSchema, {
        currentPassword: '',
        newPassword: 'corta',
      }),
    ).toEqual([
      {
        path: 'currentPassword',
        message: 'La contraseña actual es obligatoria',
      },
      {
        path: 'newPassword',
        message: 'La contraseña debe tener al menos 12 caracteres',
      },
    ]);
  });
});
