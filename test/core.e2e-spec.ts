import {
  Body,
  Controller,
  Get,
  INestApplication,
  Module,
  Post,
} from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { z } from 'zod';
import { AppModule } from '../src/app.module.js';
import { ApiError } from '../src/common/http/api-error.js';
import { configureHttpApp } from '../src/common/http/configure-http.js';
import { ZodValidationPipe } from '../src/common/validation/zod-validation.pipe.js';
import { APP_CONFIG, AppConfig } from '../src/config/config.js';
import { DatabaseService } from '../src/database/database.service.js';
import { JwtManager } from '../src/crypto/jwt.js';
import { RateLimit } from '../src/ratelimit/rate-limit.decorator.js';
import { AuthContext } from '../src/security/auth-context.js';
import {
  CurrentAuth,
  Public,
  RequirePermissions,
} from '../src/security/decorators.js';

const config = {
  nodeEnv: 'test',
  appEnv: 'development',
  port: 3000,
  databaseUrl: 'postgres://unused',
  appUrl: 'http://localhost:3000',
  jwtSecret: '12345678901234567890123456789012',
  jwtAccessTtl: 900,
  mailTransport: 'file',
  smtpUrl: '',
  smtpTlsInsecure: false,
  mailFrom: 'ObraFlow <no-reply@obraflow.local>',
  defaultCurrency: 'COP',
  companyTaxId: '',
  companyTagline: '',
} satisfies AppConfig;

const schema = z.object({
  name: z.string({ error: 'El nombre es obligatorio' }),
});

/** Rutas de prueba que ejercitan cada pieza del núcleo. */
@Controller('probe')
class ProbeController {
  @Public()
  @Post('body')
  body(@Body(new ZodValidationPipe(schema)) body: { name: string }) {
    return body;
  }

  @Public()
  @Post('optional')
  optional(
    @Body(new ZodValidationPipe(schema, { allowEmptyBody: true }))
    body: unknown,
  ) {
    return { empty: body === undefined };
  }

  @RequirePermissions('tenant.view')
  @Get('secure')
  secure(@CurrentAuth() auth: AuthContext) {
    return { userId: auth.userId, tenantId: auth.tenantId };
  }

  @Public()
  @RateLimit({ scope: 'probe-ip', limit: 2, windowMs: 60_000, key: 'ip' })
  @Get('limited')
  limited() {
    return 'ok';
  }

  @Public()
  @Get('boom')
  boom(): never {
    throw new Error('detalle interno secreto');
  }

  @Public()
  @Get('conflict')
  conflict(): never {
    throw new ApiError(409, 'CONFLICT_X', 'Conflicto', { a: 1 });
  }
}

@Module({ controllers: [ProbeController] })
class ProbeModule {}

const membershipRow = {
  role_id: 'r-1',
  status: 'active',
  email_verified_at: '2026-01-01 00:00:00+00',
  permission_key: 'tenant.view',
};

describe('núcleo HTTP (e2e)', () => {
  let app: INestApplication;
  let token: string;

  beforeAll(async () => {
    const db = {
      query: vi.fn(async (sql: string) => ({
        rows: sql.includes('FROM memberships') ? [membershipRow] : [],
      })),
    };
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule, ProbeModule],
    })
      .overrideProvider(APP_CONFIG)
      .useValue(config)
      .overrideProvider(DatabaseService)
      .useValue(db)
      .compile();

    app = moduleRef.createNestApplication<NestExpressApplication>({
      bodyParser: false,
      rawBody: true,
    });
    configureHttpApp(app as NestExpressApplication);
    await app.init();
    token = new JwtManager(config).sign('u-1', 't-1', 's-1');
  });

  afterAll(async () => {
    await app.close();
  });

  const server = () => app.getHttpServer();

  it('GET /api/v1 responde Hello World! como texto plano con X-Request-Id', async () => {
    const res = await request(server()).get('/api/v1').expect(200);
    expect(res.text).toBe('Hello World!');
    expect(res.headers['content-type']).toBe('text/plain; charset=utf-8');
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('CORS: preflight 204 con las cabeceras de Go', async () => {
    const res = await request(server())
      .options('/api/v1/probe/body')
      .set('Origin', 'http://localhost:5173')
      .expect(204);
    expect(res.headers['access-control-allow-origin']).toBe('*');
    expect(res.headers['access-control-allow-headers']).toBe(
      'Accept, Authorization, Content-Type',
    );
    expect(res.headers['access-control-max-age']).toBe('300');
  });

  it('ruta inexistente -> 404 NOT_FOUND "Cannot METHOD path"', async () => {
    const res = await request(server()).get('/api/v1/no-existe').expect(404);
    expect(res.body).toEqual({
      statusCode: 404,
      error: 'NOT_FOUND',
      message: 'Cannot GET /api/v1/no-existe',
    });
  });

  it('JSON inválido -> 400 VALIDATION_ERROR "JSON inválido" (cualquier Content-Type)', async () => {
    const res = await request(server())
      .post('/api/v1/probe/body')
      .set('Content-Type', 'text/plain')
      .send('{no es json')
      .expect(400);
    expect(res.body).toEqual({
      statusCode: 400,
      error: 'VALIDATION_ERROR',
      message: 'Datos inválidos',
      details: [{ path: '', message: 'JSON inválido' }],
    });
  });

  it('cuerpo mayor de 4 MiB -> 400 "JSON inválido"', async () => {
    const big = `{"name":"${'a'.repeat(4 * 1024 * 1024)}"}`;
    const res = await request(server())
      .post('/api/v1/probe/body')
      .set('Content-Type', 'application/json')
      .send(big)
      .expect(400);
    expect(res.body.details).toEqual([{ path: '', message: 'JSON inválido' }]);
  });

  it('cuerpo vacío -> 400 "Cuerpo JSON requerido" (sin cuerpo y con Content-Length 0)', async () => {
    const none = await request(server()).post('/api/v1/probe/body').expect(400);
    expect(none.body.details).toEqual([
      { path: '', message: 'Cuerpo JSON requerido' },
    ]);

    const zero = await request(server())
      .post('/api/v1/probe/body')
      .set('Content-Type', 'application/json')
      .send('')
      .expect(400);
    expect(zero.body.details).toEqual([
      { path: '', message: 'Cuerpo JSON requerido' },
    ]);
  });

  it('cuerpo válido pasa por zod; fallo -> issues con path', async () => {
    await request(server())
      .post('/api/v1/probe/body')
      .send({ name: 'Ana' })
      .expect(201, { name: 'Ana' });
    const res = await request(server())
      .post('/api/v1/probe/body')
      .send({ name: 5 })
      .expect(400);
    expect(res.body.error).toBe('VALIDATION_ERROR');
    expect(res.body.details).toEqual([
      { path: 'name', message: 'El nombre es obligatorio' },
    ]);
  });

  it('allowEmptyBody acepta cuerpo vacío', async () => {
    await request(server())
      .post('/api/v1/probe/optional')
      .expect(201, { empty: true });
  });

  it('ApiError se escribe con su status, código y details', async () => {
    const res = await request(server())
      .get('/api/v1/probe/conflict')
      .expect(409);
    expect(res.body).toEqual({
      statusCode: 409,
      error: 'CONFLICT_X',
      message: 'Conflicto',
      details: { a: 1 },
    });
  });

  it('error no ApiError -> 500 INTERNAL_ERROR sin filtrar el mensaje', async () => {
    const res = await request(server()).get('/api/v1/probe/boom').expect(500);
    expect(res.body).toEqual({
      statusCode: 500,
      error: 'INTERNAL_ERROR',
      message: 'Error interno',
    });
    expect(JSON.stringify(res.body)).not.toContain('secreto');
  });

  it('ruta protegida sin token -> 401 TOKEN_INVALID', async () => {
    const res = await request(server()).get('/api/v1/probe/secure').expect(401);
    expect(res.body).toMatchObject({
      statusCode: 401,
      error: 'TOKEN_INVALID',
      message: 'Falta el access token',
    });
  });

  it('ruta protegida con token y permiso -> 200 con AuthContext', async () => {
    const res = await request(server())
      .get('/api/v1/probe/secure')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(res.body).toEqual({ userId: 'u-1', tenantId: 't-1' });
  });

  it('@RateLimit por ruta: la tercera petición recibe 429 RATE_LIMITED', async () => {
    await request(server()).get('/api/v1/probe/limited').expect(200);
    await request(server()).get('/api/v1/probe/limited').expect(200);
    const res = await request(server())
      .get('/api/v1/probe/limited')
      .expect(429);
    expect(res.body).toEqual({
      statusCode: 429,
      error: 'RATE_LIMITED',
      message: 'Too Many Requests',
    });
  });

  it('el rate limit global se aplica ANTES que la seguridad: tras 100 peticiones, 429 aunque no haya token', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 150; i++) {
      const res = await request(server()).get('/api/v1/probe/secure');
      statuses.push(res.status);
    }
    const firstLimited = statuses.indexOf(429);
    expect(firstLimited).toBeGreaterThan(0);
    expect(statuses.slice(firstLimited).every((s) => s === 429)).toBe(true);
  });
});
