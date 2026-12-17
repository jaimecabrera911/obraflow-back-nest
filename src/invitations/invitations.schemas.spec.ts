import { describe, expect, it } from 'vitest';
import {
  AcceptInvitationBody,
  CreateInvitationBody,
} from './invitations.schemas.js';

// Mensajes y orden de issues de internal/invitations/invitations.go.

const UUID = '6f1d2c3a-1b2c-4d5e-8f90-a1b2c3d4e5f6';

function issuesOf(result: { success: boolean; error?: { issues: unknown[] } }) {
  return result.success ? [] : (result.error?.issues ?? []);
}

describe('CreateInvitationBody', () => {
  it('devuelve los issues de email y roleId en español y en ese orden', () => {
    const result = CreateInvitationBody.safeParse({
      email: 'no-es-email',
      roleId: 'no-uuid',
    });
    expect(issuesOf(result)).toEqual([
      expect.objectContaining({ path: ['email'], message: 'Email inválido' }),
      expect.objectContaining({
        path: ['roleId'],
        message: 'El ID del rol debe ser un UUID válido',
      }),
    ]);
  });

  it('normaliza el email (trim y minúsculas) y acepta el UUID', () => {
    const result = CreateInvitationBody.parse({
      email: '  Luis@ACME.com ',
      roleId: UUID.toUpperCase(),
    });
    expect(result).toEqual({ email: 'luis@acme.com', roleId: UUID, area: null });
  });

  it('acepta un área válida y rechaza una desconocida', () => {
    const base = { email: 'luis@acme.com', roleId: UUID };
    expect(CreateInvitationBody.parse({ ...base, area: 'ventas' }).area).toBe(
      'ventas',
    );
    expect(
      CreateInvitationBody.safeParse({ ...base, area: 'otra' }).success,
    ).toBe(false);
  });
});

describe('AcceptInvitationBody', () => {
  it('rechaza un token vacío con el mensaje de Go', () => {
    const result = AcceptInvitationBody.safeParse({ token: '' });
    expect(issuesOf(result)).toEqual([
      expect.objectContaining({
        path: ['token'],
        message: 'El token es obligatorio',
      }),
    ]);
  });

  it('exige 2 a 120 caracteres en el nombre tras recortarlo', () => {
    const result = AcceptInvitationBody.safeParse({ token: 'x', name: ' A ' });
    expect(issuesOf(result)).toEqual([
      expect.objectContaining({
        path: ['name'],
        message: 'El nombre debe tener al menos 2 caracteres',
      }),
    ]);
  });

  it('aplica la política de contraseña de auth', () => {
    const result = AcceptInvitationBody.safeParse({
      token: 'x',
      password: 'corta',
    });
    expect(issuesOf(result)).toEqual([
      expect.objectContaining({
        path: ['password'],
        message: 'La contraseña debe tener al menos 12 caracteres',
      }),
    ]);
  });

  it('acepta null y omitidos en nombre y contraseña (cuenta existente)', () => {
    expect(
      AcceptInvitationBody.parse({ token: 'x', name: null, password: null }),
    ).toEqual({ token: 'x', name: null, password: null });
    expect(AcceptInvitationBody.parse({ token: 'x' })).toEqual({ token: 'x' });
  });
});
