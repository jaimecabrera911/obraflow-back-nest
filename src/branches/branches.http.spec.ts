import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiErrorFilter } from '../common/http/api-error.filter.js';
import { configureHttpApp } from '../common/http/configure-http.js';
import { APP_CONFIG, type AppConfig } from '../config/config.js';
import { DatabaseService } from '../database/database.service.js';
import { AuthContext } from '../security/auth-context.js';
import { CatalogModule } from '../catalog/catalog.module.js';
import { BranchesModule } from './branches.module.js';

// Cableado HTTP real (rutas, códigos, envelope de error) con DatabaseService mockeado.
// Comprueba las rutas de sucursales y de catálogo que monta cada módulo; la lógica está en los demás specs.

const BRANCH_ID = '11111111-1111-4111-8111-111111111111';
const CATALOG_ID = '44444444-4444-4444-8444-444444444444';

const BRANCH_ROW = {
  id: BRANCH_ID,
  tenant_id: 't1',
  name: 'Sucursal Norte',
  code: 'NORTE',
  is_default: false,
  status: 'active',
  address: null,
  city: null,
  phone: null,
  email: null,
  created_at: '2026-11-23 10:00:00+00',
  updated_at: '2026-11-23 10:00:00+00',
};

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
  mailFrom: 'no-reply@example.com',
  defaultCurrency: 'COP',
} as unknown as AppConfig;

describe('branches and catalog HTTP wiring', () => {
  let app: NestExpressApplication;
  let query: ReturnType<typeof vi.fn>;
  let txQuery: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    query = vi.fn(async (sql: string) => {
      if (sql.includes('count(*)::int AS count FROM crm_clients'))
        return { rows: [{ count: 0 }] };
      if (sql.startsWith('SELECT') && sql.includes('FROM branches WHERE id'))
        return { rows: [BRANCH_ROW] };
      if (sql.startsWith('INSERT INTO catalog_items'))
        return {
          rows: [
            {
              id: CATALOG_ID,
              code: null,
              name: 'x',
              category: 'material',
              unit: 'un',
              unit_cost: 1,
              suggested_supplier: null,
              notes: null,
              created_at: '2026-12-10 09:00:00+00',
              updated_at: '2026-12-10 09:00:00+00',
            },
          ],
        };
      if (sql.startsWith('DELETE FROM catalog_items'))
        return { rows: [], rowCount: 1 };
      return { rows: [], rowCount: 0 };
    });
    txQuery = vi.fn(async (sql?: string) => {
      if (String(sql).startsWith('INSERT INTO catalog_items'))
        return { rows: [{ id: CATALOG_ID }] };
      return { rows: [{ ...BRANCH_ROW, is_default: true }] };
    });
    const db = {
      query,
      transaction: vi.fn(
        async (fn: (tx: { query: typeof txQuery }) => Promise<unknown>) =>
          fn({ query: txQuery }),
      ),
    };

    const moduleRef = await Test.createTestingModule({
      imports: [BranchesModule, CatalogModule],
    })
      .overrideProvider(DatabaseService)
      .useValue(db)
      .overrideProvider(APP_CONFIG)
      .useValue(config)
      .compile();

    app = moduleRef.createNestApplication<NestExpressApplication>({
      bodyParser: false,
      rawBody: true,
    });
    configureHttpApp(app);
    app.useGlobalFilters(new ApiErrorFilter());
    // Sustituye al SecurityGuard global (que vive en AppModule): fija el contexto de tenant.
    app.use((req: { auth?: AuthContext }, _res: unknown, next: () => void) => {
      req.auth = new AuthContext('u1', 't1', 's1', 'r1', new Set());
      next();
    });
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('POST /branches without a body answers 400 with the core message', async () => {
    const res = await request(app.getHttpServer()).post('/api/v1/branches');
    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      statusCode: 400,
      error: 'VALIDATION_ERROR',
      message: 'Datos inválidos',
      details: [{ path: '', message: 'Cuerpo JSON requerido' }],
    });
  });

  it('GET /branches/:id with an invalid uuid answers 400 with path id', async () => {
    const res = await request(app.getHttpServer()).get(
      '/api/v1/branches/no-uuid',
    );
    expect(res.status).toBe(400);
    expect(res.body.details).toEqual([
      { path: 'id', message: 'El ID debe ser un UUID válido' },
    ]);
  });

  it('POST /branches/:id/set-default answers 200 and runs the transaction', async () => {
    const res = await request(app.getHttpServer()).post(
      `/api/v1/branches/${BRANCH_ID}/set-default`,
    );
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: BRANCH_ID, isDefault: true });
    expect(txQuery).toHaveBeenCalledTimes(2);
  });

  it('DELETE /branches/:id answers 204 with no body', async () => {
    const res = await request(app.getHttpServer()).delete(
      `/api/v1/branches/${BRANCH_ID}`,
    );
    expect(res.status).toBe(204);
    expect(res.text).toBe('');
  });

  it('POST /catalog/seed answers 201 and inserts the default items', async () => {
    const res = await request(app.getHttpServer()).post('/api/v1/catalog/seed');
    expect(res.status).toBe(201);
    expect(res.body).toHaveProperty('data');
    const inserts = txQuery.mock.calls.filter(([sql]) =>
      String(sql).startsWith('INSERT INTO catalog_items'),
    );
    expect(inserts).toHaveLength(10);
  });

  it('DELETE /catalog/:id answers 204', async () => {
    const res = await request(app.getHttpServer()).delete(
      `/api/v1/catalog/${CATALOG_ID}`,
    );
    expect(res.status).toBe(204);
  });

  it('PUT /catalog/:id with an invalid body answers 400 with the Go message for category', async () => {
    const res = await request(app.getHttpServer())
      .put(`/api/v1/catalog/${CATALOG_ID}`)
      .send({ name: 'Arena', category: 'otra', unit: 'kg', unitCost: 1 });
    expect(res.status).toBe(400);
    expect(res.body.details).toEqual([
      {
        path: 'category',
        message:
          'Categoría inválida; use material, labor, subcontract o equipment',
      },
    ]);
  });
});
