// Especificación OpenAPI y Swagger UI (port de internal/docs/openapi.go).
import { extensionPaths } from './extension-paths.js';
import { type M, mergePaths } from './openapi-helpers.js';
import {
  authPaths,
  crmProjectPaths,
  platformBranchPaths,
  tenantRoleMemberPaths,
} from './paths.js';
import { schedulePaths } from './schedule-paths.js';

export const swaggerUIHTML = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <title>ObraFlow API Docs</title>
  <link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5/swagger-ui.css" />
</head>
<body>
  <div id="swagger-ui"></div>
  <script src="https://unpkg.com/swagger-ui-dist@5/swagger-ui-bundle.js"></script>
  <script>
    window.ui = SwaggerUIBundle({
      url: '/api/v1/docs-json',
      dom_id: '#swagger-ui',
      persistAuthorization: true,
    });
  </script>
</body>
</html>`;

export function buildOpenAPISpec(): M {
  return {
    openapi: '3.0.3',
    info: {
      title: 'ObraFlow API',
      version: '1.0',
      description:
        'API multi-tenant de gestión de obras. Los errores siempre tienen la forma `{ statusCode, error, message, details? }`, con `error` como código estable (`VALIDATION_ERROR`, `CONFLICT`, `RATE_LIMITED`…).',
    },
    servers: [{ url: '/api/v1' }],
    components: {
      securitySchemes: {
        bearer: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          description: 'Introduce tu access token JWT',
        },
      },
    },
    paths: mergePaths(
      authPaths(),
      tenantRoleMemberPaths(),
      platformBranchPaths(),
      crmProjectPaths(),
      schedulePaths(),
      extensionPaths(),
    ),
  };
}

export const cachedSpec: M = buildOpenAPISpec();
