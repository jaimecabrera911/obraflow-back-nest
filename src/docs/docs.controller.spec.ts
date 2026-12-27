import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DocsController } from './docs.controller.js';

describe('DocsController', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [DocsController],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /docs-json devuelve la especificación OpenAPI', async () => {
    const res = await request(app.getHttpServer())
      .get('/docs-json')
      .expect(200);

    expect(res.headers['content-type']).toMatch(/^application\/json/);
    expect(res.body).toMatchObject({
      openapi: '3.0.3',
      info: { title: 'ObraFlow API', version: '1.0' },
      servers: [{ url: '/api/v1' }],
    });
    expect(res.body.paths).toBeTypeOf('object');
    expect(res.body.paths['/auth/login']).toHaveProperty('post');
    expect(res.body.paths['/crm/projects/{projectId}/schedule']).toHaveProperty(
      'get',
    );
  });

  it('documenta las rutas propias de portal, costos, notificaciones y cierre', async () => {
    const res = await request(app.getHttpServer()).get('/docs-json').expect(200);
    for (const [path, method] of [
      ['/public/portal/{token}', 'get'],
      ['/public/portal/{token}/request-changes', 'post'],
      ['/public/quote/{branchCode}', 'post'],
      ['/budget-templates/{id}', 'put'],
      ['/crm/projects/{id}/change-orders/{changeOrderId}/quote', 'put'],
      ['/crm/projects/{id}/expenses/{expenseId}/approve', 'post'],
      ['/notifications/read-all', 'post'],
      ['/crm/projects/{id}/closeout', 'get'],
    ])
      expect(res.body.paths[path]).toHaveProperty(method);
  });

  it('GET /docs devuelve el HTML de Swagger UI', async () => {
    const res = await request(app.getHttpServer()).get('/docs').expect(200);

    expect(res.headers['content-type']).toBe('text/html; charset=utf-8');
    expect(res.text).toContain('<!DOCTYPE html>');
    expect(res.text).toContain("url: '/api/v1/docs-json'");
  });
});
