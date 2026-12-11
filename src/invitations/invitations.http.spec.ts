import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiErrorFilter } from '../common/http/api-error.filter.js';
import { ApiError } from '../common/http/api-error.js';
import { ErrorReporter } from '../logging/error-reporter.js';
import { AuthContext } from '../security/auth-context.js';
import { InvitationsController } from './invitations.controller.js';
import { InvitationsService } from './invitations.service.js';

// Códigos HTTP reales de las rutas. Sin guards: la seguridad la cubre security.guard.spec.ts.

const UUID = '6f1d2c3a-1b2c-4d5e-8f90-a1b2c3d4e5f6';
const AUTH = new AuthContext('u1', 't1', 's1', 'r1', new Set());

describe('InvitationsController (HTTP)', () => {
  let app: INestApplication;
  const service = {
    createInvitation: vi.fn(),
    listInvitations: vi.fn(),
    cancelInvitation: vi.fn(),
    acceptInvitation: vi.fn(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    const moduleRef = await Test.createTestingModule({
      controllers: [InvitationsController],
      providers: [{ provide: InvitationsService, useValue: service }],
    }).compile();
    app = moduleRef.createNestApplication();
    // SecurityGuard rellena `auth` en las rutas protegidas; sin guard lo simulamos aquí.
    app.use((req: { auth?: AuthContext }, _res: unknown, next: () => void) => {
      req.auth = AUTH;
      next();
    });
    app.useGlobalFilters(
      new ApiErrorFilter({
        report: vi.fn(),
      } as unknown as ErrorReporter),
    );
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('POST /members/invitations responde 201', async () => {
    service.createInvitation.mockResolvedValue({
      id: 'inv1',
      email: 'luis@acme.com',
      roleId: UUID,
      expiresAt: '2026-12-17T09:00:00Z',
    });
    const res = await request(app.getHttpServer())
      .post('/members/invitations')
      .send({ email: 'luis@acme.com', roleId: UUID });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ id: 'inv1', roleId: UUID });
  });

  it('POST /members/invitations responde 400 con el envelope de Go si el email es inválido', async () => {
    const res = await request(app.getHttpServer())
      .post('/members/invitations')
      .send({ email: 'mal', roleId: UUID });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      statusCode: 400,
      error: 'VALIDATION_ERROR',
      message: 'Datos inválidos',
      details: [{ path: 'email', message: 'Email inválido' }],
    });
  });

  it('DELETE /members/invitations/:id responde 204 sin cuerpo', async () => {
    service.cancelInvitation.mockResolvedValue(undefined);
    const res = await request(app.getHttpServer()).delete(
      `/members/invitations/${UUID}`,
    );
    expect(res.status).toBe(204);
    expect(res.text).toBe('');
  });

  it('POST /invitations/accept responde 201 con la sesión en cuenta nueva', async () => {
    service.acceptInvitation.mockResolvedValue({
      status: 'created',
      session: { accessToken: 'a', refreshToken: 'r', expiresIn: 900 },
    });
    const res = await request(app.getHttpServer())
      .post('/invitations/accept')
      .send({ token: 'tok', name: 'Luis Soto', password: 'una-clave-larga-1' });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      accessToken: 'a',
      refreshToken: 'r',
      expiresIn: 900,
    });
  });

  it('POST /invitations/accept responde 200 con el tenant en cuenta existente', async () => {
    service.acceptInvitation.mockResolvedValue({
      status: 'existing',
      tenant: { tenantId: UUID, tenantName: 'ACME' },
    });
    const res = await request(app.getHttpServer())
      .post('/invitations/accept')
      .send({ token: 'tok' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ tenantId: UUID, tenantName: 'ACME' });
  });

  it('propaga ApiError de negocio con su código', async () => {
    service.acceptInvitation.mockRejectedValue(
      new ApiError(
        400,
        'TOKEN_EXPIRED',
        'El enlace ha caducado; solicita una nueva invitación',
      ),
    );
    const res = await request(app.getHttpServer())
      .post('/invitations/accept')
      .send({ token: 'tok' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('TOKEN_EXPIRED');
  });
});
