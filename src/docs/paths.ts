// Generado mecánicamente desde internal/docs (Go). Mantener sincronizado con el origen.
import {
  type M,
  arrProp,
  boolProp,
  errEx,
  intProp,
  jsonBody,
  objSchema,
  opSpec,
  pageQueryParams,
  pathUUID,
  queryParam,
  resp,
  respExamples,
  respNamed,
  strProp,
} from './openapi-helpers.js';
import {
  exForbidden,
  exRateLimited,
  exSuspended,
  exTokenInvalid,
  exValidation,
} from './openapi-helpers.js';
import {
  exActivity,
  exBranch,
  exBudget,
  exCatalogItem,
  exClient,
  exContact,
  exDeal,
  exDesignProject,
  exProject,
  exQuote,
  exSession,
  exSurvey,
  exSurveyPhoto,
  exTenant,
} from './spec-examples.js';

export function authPaths(): M {
  const pwProp = strProp(
    'Entre 12 y 128 caracteres, sin contraseñas comunes',
    'obraflow-2026-segura',
    { minLength: 12, maxLength: 128 },
  );
  const emailProp = strProp(
    'Email único; se normaliza a minúsculas',
    'ana@acme.com',
    { format: 'email', maxLength: 254 },
  );
  const tokProp = strProp(
    'Token opaco recibido en el correo',
    'kZ3v1oQ8mS2pXc7rT9wYbN4hL6jF0dGaE5uI1sVqA8o',
  );
  const rtProp = strProp(
    'Refresh token opaco recibido al iniciar sesión',
    'mS2pXc7rT9wYbN4hL6jF0dGaE5uI1sVqA8o',
  );

  return {
    '/': {
      get: opSpec(
        'App',
        'Health / Hello World',
        'Comprobación rápida de disponibilidad del servicio.',
        false,
        null,
        null,
        {
          '200': {
            description: 'Servicio disponible',
            content: { 'text/plain': { example: 'Hello World!' } },
          },
        },
      ),
    },
    '/auth/register': {
      post: opSpec(
        'Auth',
        'Registra un usuario y crea su tenant',
        'Crea en una transacción el usuario, el tenant, sus tres roles de sistema (owner, admin, member), la membresía `owner` y un token de verificación.',
        false,
        null,
        jsonBody(
          objSchema(
            {
              name: strProp('Nombre completo del usuario', 'Ana Pérez', {
                minLength: 2,
                maxLength: 120,
              }),
              email: emailProp,
              password: pwProp,
              tenantName: strProp(
                'Nombre de la empresa u obra que se crea con el usuario',
                'ACME Construcciones',
                { minLength: 2, maxLength: 120 },
              ),
            },
            ['name', 'email', 'password', 'tenantName'],
            {
              name: 'Ana Pérez',
              email: 'ana@acme.com',
              password: 'obraflow-2026-segura',
              tenantName: 'ACME Construcciones',
            },
          ),
          true,
        ),
        {
          '201': resp(
            'Usuario y tenant creados; el email queda pendiente de verificar',
            {
              userId: '3f1c0f5e-6a1f-4f1e-9c1e-1f2a3b4c5d6e',
              tenantId: '9b2e7d4a-1c3b-4a5f-8d9e-0a1b2c3d4e5f',
            },
          ),
          '400': resp('Cuerpo inválido', exValidation),
          '409': resp(
            'El email ya está registrado',
            errEx(409, 'CONFLICT', 'El email ya está registrado'),
          ),
          '429': resp('Más de 5 registros por IP en una hora', exRateLimited),
        },
      ),
    },
    '/auth/verify-email': {
      post: opSpec(
        'Auth',
        'Verifica el email con el token del correo',
        'Consume el token y marca el email como verificado. El token es de un solo uso y dura 24 horas.',
        false,
        null,
        jsonBody(
          objSchema({ token: tokProp }, ['token'], {
            token: 'kZ3v1oQ8mS2pXc7rT9wYbN4hL6jF0dGaE5uI1sVqA8o',
          }),
          true,
        ),
        {
          '200': resp('Email verificado', { verified: true }),
          '400': respExamples('Token inválido, ya usado o caducado', {
            TOKEN_INVALID: respNamed(
              'No existe o ya se usó',
              errEx(400, 'TOKEN_INVALID', 'El enlace no es válido'),
            ),
            TOKEN_EXPIRED: respNamed(
              'Caducado',
              errEx(
                400,
                'TOKEN_EXPIRED',
                'El enlace ha caducado; pide uno nuevo',
              ),
            ),
          }),
        },
      ),
    },
    '/auth/resend-verification': {
      post: opSpec(
        'Auth',
        'Reenvía el correo de verificación',
        'Responde siempre lo mismo, exista o no la cuenta y esté o no verificada. Cooldown de 5 minutos y máximo 3 reenvíos por hora.',
        false,
        null,
        jsonBody(
          objSchema({ email: emailProp }, ['email'], { email: 'ana@acme.com' }),
          true,
        ),
        {
          '202': resp('Respuesta genérica, sin revelar si la cuenta existe', {
            message:
              'Si la cuenta existe y no está verificada, enviamos un correo.',
          }),
          '400': resp('Cuerpo inválido', exValidation),
          '429': resp(
            'Cooldown de 5 minutos o máximo de 3 reenvíos por hora',
            errEx(
              429,
              'RATE_LIMITED',
              'Espera unos minutos antes de pedir otro correo',
            ),
          ),
        },
      ),
    },
    '/auth/login': {
      post: opSpec(
        'Auth',
        'Inicia sesión',
        'Devuelve el par de tokens, el tenant activo con su rol y permisos, y todas las membresías. Cinco fallos consecutivos bloquean la cuenta 15 minutos.',
        false,
        null,
        jsonBody(
          objSchema(
            {
              email: strProp('Email de la cuenta', 'ana@acme.com', {
                format: 'email',
              }),
              password: strProp(
                'Contraseña de la cuenta',
                'obraflow-2026-segura',
              ),
            },
            ['email', 'password'],
            {
              email: 'ana@acme.com',
              password: 'obraflow-2026-segura',
            },
          ),
          true,
        ),
        {
          '200': resp('Sesión creada', exSession),
          '400': resp('Cuerpo inválido', exValidation),
          '401': resp(
            'Credenciales incorrectas o cuenta sin membresías',
            errEx(401, 'INVALID_CREDENTIALS', 'Email o contraseña incorrectos'),
          ),
          '403': respExamples('Email sin verificar o tenant suspendido', {
            EMAIL_NOT_VERIFIED: respNamed(
              'Falta verificar el email',
              errEx(
                403,
                'EMAIL_NOT_VERIFIED',
                'Verifica tu email antes de entrar',
              ),
            ),
            TENANT_SUSPENDED: respNamed('Tenant suspendido', exSuspended),
          }),
          '423': resp(
            'Cuenta bloqueada por intentos fallidos',
            errEx(423, 'ACCOUNT_LOCKED', 'Cuenta bloqueada temporalmente', {
              details: { retryAfter: 900 },
            }),
          ),
          '429': resp(
            'Más de 10 intentos por minuto desde la misma IP o 5 por email',
            exRateLimited,
          ),
        },
      ),
    },
    '/auth/refresh': {
      post: opSpec(
        'Auth',
        'Renueva la sesión',
        'Rota el refresh token: el anterior queda revocado y enlazado al nuevo, en la misma familia y tenant. Presentar un token ya rotado revoca toda la familia.',
        false,
        null,
        jsonBody(
          objSchema({ refreshToken: rtProp }, ['refreshToken'], {
            refreshToken: 'mS2pXc7rT9wYbN4hL6jF0dGaE5uI1sVqA8o',
          }),
          true,
        ),
        {
          '200': resp(
            'Par nuevo; el refresh anterior deja de servir',
            exSession,
          ),
          '400': resp('Cuerpo inválido', exValidation),
          '401': respExamples('Token inválido, revocado o caducado', {
            TOKEN_INVALID: respNamed(
              'No existe o ya se rotó',
              errEx(
                401,
                'TOKEN_INVALID',
                'La sesión no es válida; inicia sesión de nuevo',
              ),
            ),
            TOKEN_EXPIRED: respNamed(
              'Caducado',
              errEx(
                401,
                'TOKEN_EXPIRED',
                'La sesión ha caducado; inicia sesión de nuevo',
              ),
            ),
          }),
          '403': respExamples('Membresía eliminada o tenant suspendido', {
            NOT_A_MEMBER: respNamed(
              'Ya no pertenece al tenant',
              errEx(403, 'NOT_A_MEMBER', 'Ya no perteneces a este tenant'),
            ),
            TENANT_SUSPENDED: respNamed('Tenant suspendido', exSuspended),
          }),
        },
      ),
    },
    '/auth/logout': {
      post: opSpec(
        'Auth',
        'Cierra la sesión',
        'Revoca toda la familia del refresh token. Es idempotente: repetirlo sigue respondiendo 204.',
        false,
        null,
        jsonBody(
          objSchema({ refreshToken: rtProp }, ['refreshToken'], {
            refreshToken: 'mS2pXc7rT9wYbN4hL6jF0dGaE5uI1sVqA8o',
          }),
          true,
        ),
        {
          '204': resp('Sesión cerrada (o ya cerrada)', null),
          '400': resp('Cuerpo inválido', exValidation),
        },
      ),
    },
    '/auth/switch-tenant': {
      post: opSpec(
        'Auth',
        'Cambia el tenant activo',
        'Emite un nuevo par de tokens para el tenant indicado, en una familia nueva, y revoca la familia anterior. Actualiza `last_tenant_id`.',
        true,
        null,
        jsonBody(
          objSchema(
            {
              tenantId: strProp(
                'ID del tenant al que se cambia la sesión activa',
                '9b2e7d4a-1c3b-4a5f-8d9e-0a1b2c3d4e5f',
                { format: 'uuid' },
              ),
            },
            ['tenantId'],
            { tenantId: '9b2e7d4a-1c3b-4a5f-8d9e-0a1b2c3d4e5f' },
          ),
          true,
        ),
        {
          '200': resp('Sesión cambiada al tenant destino', exSession),
          '400': resp('Cuerpo inválido', exValidation),
          '401': resp('Access token faltante o inválido', exTokenInvalid),
          '403': respExamples('No pertenece al tenant o tenant suspendido', {
            NOT_A_MEMBER: respNamed(
              'No pertenece al tenant',
              errEx(403, 'NOT_A_MEMBER', 'No perteneces a este tenant'),
            ),
            TENANT_SUSPENDED: respNamed('Tenant suspendido', exSuspended),
          }),
        },
      ),
    },
    '/auth/me': {
      get: opSpec(
        'Auth',
        'Obtiene el perfil del usuario autenticado',
        'Devuelve usuario, tenant activo, rol y permisos del tenant activo, y todas las membresías.',
        true,
        null,
        null,
        {
          '200': resp('Perfil del usuario y tenant activo', {
            user: {
              id: '3f1c0f5e-6a1f-4f1e-9c1e-1f2a3b4c5d6e',
              name: 'Ana Pérez',
              email: 'ana@acme.com',
              isPlatformAdmin: false,
            },
            activeTenant: {
              id: '9b2e7d4a-1c3b-4a5f-8d9e-0a1b2c3d4e5f',
              name: 'ACME Construcciones',
              role: {
                id: '6a4b2c1d-3e5f-4a7b-8c9d-0e1f2a3b4c5d',
                name: 'owner',
              },
              permissions: ['tenant.view', 'members.view'],
            },
            memberships: [
              {
                tenantId: '9b2e7d4a-1c3b-4a5f-8d9e-0a1b2c3d4e5f',
                tenantName: 'ACME Construcciones',
                roleName: 'owner',
              },
            ],
          }),
          '401': resp('Access token faltante o inválido', exTokenInvalid),
          '403': resp('Membresía eliminada o tenant suspendido', exSuspended),
        },
      ),
      patch: opSpec(
        'Auth',
        'Actualiza el perfil del usuario autenticado',
        'Permite actualizar el nombre del usuario autenticado.',
        true,
        null,
        jsonBody(
          objSchema(
            {
              name: strProp('Nombre completo del usuario', 'Ana P. Gómez', {
                minLength: 2,
                maxLength: 120,
              }),
            },
            ['name'],
            { name: 'Ana P. Gómez' },
          ),
          true,
        ),
        {
          '200': resp('Perfil actualizado exitosamente', {
            user: {
              id: '3f1c0f5e-6a1f-4f1e-9c1e-1f2a3b4c5d6e',
              name: 'Ana P. Gómez',
              email: 'ana@acme.com',
              isPlatformAdmin: false,
            },
          }),
          '400': resp('Cuerpo inválido', exValidation),
          '401': resp('Access token faltante o inválido', exTokenInvalid),
          '403': resp('Membresía eliminada o tenant suspendido', exSuspended),
        },
      ),
    },
    '/auth/me/password': {
      post: opSpec(
        'Auth',
        'Cambia la contraseña del usuario autenticado',
        'Valida la contraseña actual y actualiza a una nueva contraseña. Revoca todas las sesiones activas excepto la actual.',
        true,
        null,
        jsonBody(
          objSchema(
            {
              currentPassword: strProp(
                'Contraseña actual del usuario',
                'obraflow-2026-segura',
              ),
              newPassword: pwProp,
            },
            ['currentPassword', 'newPassword'],
            {
              currentPassword: 'obraflow-2026-segura',
              newPassword: 'obraflow-2026-nueva-segura',
            },
          ),
          true,
        ),
        {
          '204': resp('Contraseña cambiada exitosamente', null),
          '400': resp(
            'Contraseña actual incorrecta, contraseña nueva igual a la actual o datos inválidos',
            errEx(
              400,
              'VALIDATION_ERROR',
              'La contraseña actual es incorrecta',
            ),
          ),
          '401': resp('Access token faltante o inválido', exTokenInvalid),
          '403': resp('Membresía eliminada o tenant suspendido', exSuspended),
        },
      ),
    },
    '/auth/forgot-password': {
      post: opSpec(
        'Auth',
        'Solicita la recuperación de contraseña',
        'Responde siempre 202 con mensaje genérico. Solo envía correo si el usuario existe y su email está verificado. El enlace dura 1 hora.',
        false,
        null,
        jsonBody(
          objSchema({ email: emailProp }, ['email'], { email: 'ana@acme.com' }),
          true,
        ),
        {
          '202': resp('Respuesta genérica para no filtrar cuentas existentes', {
            message:
              'Si la cuenta existe, enviamos un correo con instrucciones.',
          }),
          '400': resp('Cuerpo inválido', exValidation),
          '429': resp(
            'Más de 10 solicitudes por IP o 3 por email en 15 minutos',
            exRateLimited,
          ),
        },
      ),
    },
    '/auth/reset-password': {
      post: opSpec(
        'Auth',
        'Restablece la contraseña',
        'Valida el token de recuperación y actualiza la contraseña. Revoca todas las sesiones anteriores y limpia los bloqueos.',
        false,
        null,
        jsonBody(
          objSchema(
            { token: tokProp, password: pwProp },
            ['token', 'password'],
            {
              token: 'kZ3v1oQ8mS2pXc7rT9wYbN4hL6jF0dGaE5uI1sVqA8o',
              password: 'obraflow-2026-segura',
            },
          ),
          true,
        ),
        {
          '200': resp('Contraseña restablecida', { reset: true }),
          '400': resp(
            'Token inválido, caducado o contraseña repetida',
            exValidation,
          ),
        },
      ),
    },
  };
}

export function tenantRoleMemberPaths(): M {
  const roleEx = {
    id: '9b2e7d4a-1c3b-4a5f-8d9e-0a1b2c3d4e5f',
    name: 'Supervisor de obra',
    description: 'Consulta y edición limitada',
    isSystem: false,
    permissions: ['tenant.view', 'members.view'],
  };
  const memberEx = {
    userId: '6a4b2c1d-3e5f-4a7b-8c9d-0e1f2a3b4c5d',
    name: 'Luis Soto',
    email: 'luis@acme.com',
    role: {
      id: '9b2e7d4a-1c3b-4a5f-8d9e-0a1b2c3d4e5f',
      name: 'Supervisor de obra',
    },
    joinedAt: '2026-11-22T21:34:25.000Z',
  };

  return {
    '/tenants/current/profile': {
      patch: opSpec(
        'Tenants',
        'Edita el perfil de la empresa',
        'Razón social, NIT, teléfono, correo, sitio web, dirección, ciudad, eslogan, color de marca y pie de documentos. Solo se actualizan las claves enviadas; "" o null borra el valor. Requiere tenant.manage. Estos datos salen en los PDF.',
        true,
        null,
        jsonBody(
          objSchema(
            {
              legalName: strProp('Razón social', 'ACME Construcciones SAS'),
              taxId: strProp('NIT', '901.234.567-8'),
              phone: strProp('Teléfono', '+57 300 123 4567'),
              email: strProp('Correo de contacto', 'contacto@acme.co'),
              website: strProp('Sitio web (se antepone https:// si falta)', 'https://acme.co'),
              address: strProp('Dirección', 'Cra 12 # 80-45'),
              department: strProp('Departamento', 'Cundinamarca'),
              city: strProp('Ciudad', 'Bogotá'),
              tagline: strProp('Eslogan', 'Remodelación y acabados'),
              brandColor: strProp('Color de marca #RRGGBB', '#EA580C'),
              documentFooter: strProp('Nota al pie de los documentos', 'Gracias por confiar en nosotros'),
            },
            [],
            { phone: '+57 300 123 4567', city: 'Bogotá' },
          ),
          true,
        ),
        {
          '200': resp('Tenant con su perfil actualizado', exTenant),
          '400': resp('Datos inválidos', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp('Sin permiso tenant.manage', exForbidden),
        },
      ),
    },
    '/tenants/current/logo': {
      get: opSpec(
        'Tenants',
        'Descarga el logo de la empresa',
        'Binario PNG, JPG o WebP. Requiere tenant.view.',
        true,
        null,
        null,
        {
          '200': { description: 'Imagen del logo' },
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '404': resp('Sin logo', errEx(404, 'NOT_FOUND', 'La empresa no tiene logo')),
        },
      ),
      put: opSpec(
        'Tenants',
        'Sube o reemplaza el logo',
        'Imagen PNG, JPG o WebP de máximo 1 MB en base64. El tipo se verifica sobre el binario. Requiere tenant.manage.',
        true,
        null,
        jsonBody(
          objSchema(
            {
              contentType: strProp('Tipo MIME', 'image/png'),
              dataBase64: strProp('Imagen en base64', 'iVBORw0KGgo='),
            },
            ['contentType', 'dataBase64'],
            { contentType: 'image/png', dataBase64: 'iVBORw0KGgo=' },
          ),
          true,
        ),
        {
          '200': resp('Tenant con hasLogo=true', exTenant),
          '400': resp('Imagen inválida o mayor a 1 MB', exValidation),
          '403': resp('Sin permiso tenant.manage', exForbidden),
        },
      ),
      delete: opSpec(
        'Tenants',
        'Elimina el logo',
        'Requiere tenant.manage.',
        true,
        null,
        null,
        {
          '200': resp('Tenant sin logo', exTenant),
          '403': resp('Sin permiso tenant.manage', exForbidden),
        },
      ),
    },
    '/tenants/current': {
      get: opSpec(
        'Tenants',
        'Obtiene los datos del tenant activo',
        'Devuelve id, name, status, createdAt y el rol del solicitante en el tenant activo resuelto desde el token.',
        true,
        null,
        null,
        {
          '200': resp(
            'Datos del tenant activo y rol del solicitante',
            exTenant,
          ),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': respExamples('Permisos insuficientes o tenant suspendido', {
            FORBIDDEN: respNamed('Sin permiso', exForbidden),
            TENANT_SUSPENDED: respNamed('Tenant suspendido', exSuspended),
          }),
        },
      ),
      patch: opSpec(
        'Tenants',
        'Actualiza el nombre del tenant activo',
        'Permite renombrar el tenant activo a los miembros con permiso tenant.manage.',
        true,
        null,
        jsonBody(
          objSchema(
            {
              name: strProp(
                'Nombre de la empresa o tenant (2-120 caracteres)',
                'ACME Construcciones S.A.',
                { minLength: 2, maxLength: 120 },
              ),
            },
            ['name'],
            { name: 'ACME Construcciones S.A.' },
          ),
          true,
        ),
        {
          '200': resp('Tenant actualizado con el nuevo nombre', {
            id: exTenant['id'],
            name: 'ACME Construcciones S.A.',
            status: 'active',
            createdAt: exTenant['createdAt'],
            role: 'owner',
          }),
          '400': resp('Nombre inválido', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp(
            'Sin permiso tenant.manage o tenant suspendido',
            exForbidden,
          ),
        },
      ),
    },
    '/permissions': {
      get: opSpec(
        'Roles',
        'Obtiene el catálogo de permisos disponibles',
        'Devuelve las claves del sistema con su descripción, agrupadas por módulo.',
        true,
        null,
        null,
        {
          '200': resp('Catálogo de permisos agrupados', {
            data: [
              {
                group: 'tenant',
                permissions: [
                  {
                    key: 'tenant.view',
                    description: 'Ver los datos del tenant',
                  },
                  {
                    key: 'tenant.manage',
                    description: 'Editar los datos del tenant',
                  },
                ],
              },
            ],
          }),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp(
            'Permisos insuficientes o tenant suspendido',
            exForbidden,
          ),
        },
      ),
    },
    '/roles': {
      get: opSpec(
        'Roles',
        'Lista los roles del tenant activo',
        'Devuelve los roles del tenant activo (sistema y personalizados) con sus permisos y memberCount.',
        true,
        null,
        null,
        {
          '200': resp('Lista de roles con permisos y memberCount', {
            data: [
              {
                id: '6a4b2c1d-3e5f-4a7b-8c9d-0e1f2a3b4c5d',
                name: 'owner',
                description: null,
                isSystem: true,
                memberCount: 1,
                permissions: [
                  'tenant.view',
                  'tenant.manage',
                  'members.view',
                  'roles.view',
                ],
              },
            ],
          }),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp(
            'Permisos insuficientes o tenant suspendido',
            exForbidden,
          ),
        },
      ),
      post: opSpec(
        'Roles',
        'Crea un rol personalizado para el tenant activo',
        'Crea un rol con nombre único en el tenant (case-insensitive) y asigna un subconjunto de permisos del catálogo.',
        true,
        null,
        jsonBody(
          objSchema(
            {
              name: strProp(
                'Nombre del rol (2-50 caracteres, único por tenant)',
                'Supervisor de obra',
                { minLength: 2, maxLength: 50 },
              ),
              description: strProp(
                'Descripción opcional del rol',
                'Consulta y edición limitada',
                { nullable: true, maxLength: 200 },
              ),
              permissions: arrProp(
                'Conjunto de permisos válidos del catálogo',
                { type: 'string' },
                ['tenant.view', 'members.view'],
              ),
            },
            ['name', 'permissions'],
            {
              name: 'Supervisor de obra',
              description: 'Consulta y edición limitada',
              permissions: ['tenant.view', 'members.view'],
            },
          ),
          true,
        ),
        {
          '201': resp('Rol personalizado creado', roleEx),
          '400': resp('Cuerpo inválido o permisos desconocidos', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp('Sin permiso roles.manage', exForbidden),
          '409': resp(
            'Nombre duplicado en el tenant',
            errEx(409, 'CONFLICT', 'Ya existe un rol con ese nombre'),
          ),
        },
      ),
    },
    '/roles/{id}': {
      patch: opSpec(
        'Roles',
        'Modifica un rol personalizado',
        'Reemplaza nombre, descripción y permisos de un rol no del sistema, o lo activa/desactiva enviando solo { active }. Un rol desactivado conserva sus permisos guardados pero sus miembros no reciben ninguno. No se puede editar ni desactivar el propio rol.',
        true,
        [
          pathUUID(
            'id',
            'ID del rol en formato UUID',
            '9b2e7d4a-1c3b-4a5f-8d9e-0a1b2c3d4e5f',
          ),
        ],
        jsonBody(
          objSchema(
            {
              name: strProp('Nombre del rol', 'Supervisor de obra'),
              description: strProp(
                'Descripción opcional',
                'Consulta y edición limitada',
                { nullable: true },
              ),
              active: boolProp('Enviado solo, activa o desactiva el rol', true),
              permissions: arrProp(
                'Lista completa de permisos',
                { type: 'string' },
                ['tenant.view'],
              ),
            },
            null,
            {
              name: 'Supervisor de obra',
              description: 'Consulta y edición limitada',
              permissions: ['tenant.view'],
            },
          ),
          true,
        ),
        {
          '200': resp('Rol actualizado', roleEx),
          '400': resp('Cuerpo o ID inválido', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp(
            'Sin permiso o intento de editar rol del sistema',
            exForbidden,
          ),
          '404': resp(
            'Rol no encontrado en el tenant',
            errEx(404, 'NOT_FOUND', 'El rol no existe'),
          ),
          '409': respExamples(
            'Conflicto por nombre duplicado o edición del propio rol',
            {
              SELF_ROLE_DEACTIVATE: respNamed(
                'Desactivar el propio rol',
                errEx(409, 'SELF_ROLE_DEACTIVATE', 'No puedes desactivar el rol que tienes asignado'),
              ),
              SELF_ROLE_EDIT: respNamed(
                'Edición del propio rol',
                errEx(409, 'SELF_ROLE_EDIT', 'No puedes editar tu propio rol'),
              ),
              CONFLICT: respNamed(
                'Nombre duplicado',
                errEx(409, 'CONFLICT', 'Ya existe un rol con ese nombre'),
              ),
            },
          ),
        },
      ),
      delete: opSpec(
        'Roles',
        'Elimina un rol personalizado',
        'Elimina un rol personalizado siempre que no esté asignado a ningún miembro del tenant.',
        true,
        [
          pathUUID(
            'id',
            'ID del rol en formato UUID',
            '9b2e7d4a-1c3b-4a5f-8d9e-0a1b2c3d4e5f',
          ),
        ],
        null,
        {
          '204': resp('Rol eliminado exitosamente', null),
          '400': resp('ID inválido', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp(
            'Sin permiso o intento de borrar rol del sistema',
            exForbidden,
          ),
          '404': resp(
            'Rol no encontrado en el tenant',
            errEx(404, 'NOT_FOUND', 'El rol no existe'),
          ),
          '409': resp(
            'Rol en uso por uno o más miembros',
            errEx(
              409,
              'ROLE_IN_USE',
              'El rol está asignado a miembros y no se puede borrar',
            ),
          ),
        },
      ),
    },
    '/members': {
      get: opSpec(
        'Members',
        'Lista los miembros del tenant activo',
        'Devuelve los miembros paginados del tenant activo con su rol y fecha de incorporación.',
        true,
        [
          ...pageQueryParams(),
          queryParam(
            'search',
            'Búsqueda por coincidencia parcial en nombre o email',
            { type: 'string', example: 'luis' },
          ),
          queryParam(
            'area',
            'Filtra por área (lista separada por comas): administrativa, ventas, mano_de_obra',
            { type: 'string', example: 'ventas,administrativa' },
          ),
        ],
        null,
        {
          '200': resp('Lista paginada de miembros del tenant', {
            data: [memberEx],
            meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
          }),
          '400': resp('Parámetros de consulta inválidos', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp(
            'Permisos insuficientes o tenant suspendido',
            exForbidden,
          ),
        },
      ),
    },
    '/members/assignable': {
      get: opSpec(
        'Members',
        'Lista los posibles responsables de un trato del CRM',
        'Miembros activos de las áreas ventas y administrativa (userId, name, area). Requiere crm.deals.view.',
        true,
        null,
        null,
        {
          '200': resp('Miembros asignables', {
            data: [
              {
                userId: '3f1c2b4a-5d6e-4f70-8a9b-0c1d2e3f4a5b',
                name: 'Luis Pérez',
                area: 'ventas',
              },
            ],
          }),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp(
            'Permisos insuficientes o tenant suspendido',
            exForbidden,
          ),
        },
      ),
    },
    '/members/{userId}': {
      patch: opSpec(
        'Members',
        'Actualiza el rol de un miembro del tenant',
        'Cambia el rol de un miembro. No permite modificar al propietario, asignarse un rol a uno mismo ni asignar el rol owner.',
        true,
        [
          pathUUID(
            'userId',
            'ID del usuario miembro en formato UUID',
            '6a4b2c1d-3e5f-4a7b-8c9d-0e1f2a3b4c5d',
          ),
        ],
        jsonBody(
          objSchema(
            {
              roleId: strProp(
                'ID del rol a asignar al miembro',
                '9b2e7d4a-1c3b-4a5f-8d9e-0a1b2c3d4e5f',
                { format: 'uuid' },
              ),
            },
            ['roleId'],
            { roleId: '9b2e7d4a-1c3b-4a5f-8d9e-0a1b2c3d4e5f' },
          ),
          true,
        ),
        {
          '200': resp('Rol del miembro actualizado exitosamente', memberEx),
          '400': resp(
            'Cuerpo inválido o intento de asignar el rol owner',
            errEx(400, 'VALIDATION_ERROR', 'No se puede asignar el rol owner'),
          ),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp(
            'Permisos insuficientes o tenant suspendido',
            exForbidden,
          ),
          '404': resp(
            'Miembro o rol no encontrado en el tenant activo',
            errEx(404, 'NOT_FOUND', 'Miembro no encontrado'),
          ),
          '409': respExamples(
            'Conflicto por protección de owner o modificación del propio rol',
            {
              LAST_OWNER: respNamed(
                'Modificar al owner',
                errEx(
                  409,
                  'LAST_OWNER',
                  'No se puede modificar el rol del propietario',
                ),
              ),
              CONFLICT: respNamed(
                'Modificar propio rol',
                errEx(409, 'CONFLICT', 'No puedes cambiar tu propio rol'),
              ),
            },
          ),
        },
      ),
      delete: opSpec(
        'Members',
        'Elimina a un miembro o permite salir del tenant',
        'Quita la membresía de un usuario. Requiere members.remove o ser el propio usuario saliendo. No permite eliminar al propietario.',
        true,
        [
          pathUUID(
            'userId',
            'ID del usuario miembro en formato UUID',
            '6a4b2c1d-3e5f-4a7b-8c9d-0e1f2a3b4c5d',
          ),
        ],
        null,
        {
          '204': resp('Membresía eliminada correctamente', null),
          '400': resp('ID de usuario inválido', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp(
            'Permisos insuficientes o tenant suspendido',
            exForbidden,
          ),
          '404': resp(
            'Miembro no encontrado en el tenant activo',
            errEx(404, 'NOT_FOUND', 'Miembro no encontrado'),
          ),
          '409': resp(
            'Intento de eliminar al owner',
            errEx(
              409,
              'LAST_OWNER',
              'No se puede eliminar al propietario del tenant',
            ),
          ),
        },
      ),
    },
    '/members/invitations': {
      post: opSpec(
        'Members',
        'Invita a un usuario al tenant activo',
        'Crea una invitación con email, rol y token de un solo uso válido por 7 días. Envía correo con el enlace de aceptación.',
        true,
        null,
        jsonBody(
          objSchema(
            {
              email: strProp('Email del usuario a invitar', 'luis@acme.com', {
                format: 'email',
              }),
              roleId: strProp(
                'ID del rol a asignar al invitado',
                '6a4b2c1d-3e5f-4a7b-8c9d-0e1f2a3b4c5d',
                { format: 'uuid' },
              ),
              area: strProp('Área del invitado (opcional)', 'ventas', {
                enum: ['administrativa', 'ventas', 'mano_de_obra'],
              }),
            },
            ['email', 'roleId'],
            {
              email: 'luis@acme.com',
              roleId: '6a4b2c1d-3e5f-4a7b-8c9d-0e1f2a3b4c5d',
            },
          ),
          true,
        ),
        {
          '201': resp('Invitación creada y correo enviado', {
            id: '4a7b8c9d-0e1f-2a3b-4c5d-6e7f8a9b0c1d',
            email: 'luis@acme.com',
            roleId: '6a4b2c1d-3e5f-4a7b-8c9d-0e1f2a3b4c5d',
            expiresAt: '2026-11-29T21:34:25.000Z',
          }),
          '400': resp(
            'Cuerpo inválido o rol owner',
            errEx(
              400,
              'VALIDATION_ERROR',
              'No se puede invitar con el rol owner',
            ),
          ),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp(
            'Permisos insuficientes o tenant suspendido',
            exForbidden,
          ),
          '404': resp(
            'El rol no existe en el tenant activo',
            errEx(404, 'NOT_FOUND', 'El rol no existe en el tenant activo'),
          ),
          '409': respExamples(
            'Usuario ya miembro o invitación pendiente duplicada',
            {
              ALREADY_MEMBER: respNamed(
                'Ya es miembro',
                errEx(
                  409,
                  'ALREADY_MEMBER',
                  'El usuario ya es miembro de este tenant',
                ),
              ),
              INVITATION_PENDING: respNamed(
                'Invitación pendiente',
                errEx(
                  409,
                  'INVITATION_PENDING',
                  'Ya existe una invitación pendiente para este email',
                ),
              ),
            },
          ),
          '429': resp(
            'Límite de invitaciones por hora alcanzado',
            exRateLimited,
          ),
        },
      ),
      get: opSpec(
        'Members',
        'Lista las invitaciones pendientes del tenant activo',
        'Devuelve las invitaciones vigentes no aceptadas con su rol, creador y fecha de caducidad.',
        true,
        null,
        null,
        {
          '200': resp('Lista de invitaciones pendientes', {
            data: [
              {
                id: '4a7b8c9d-0e1f-2a3b-4c5d-6e7f8a9b0c1d',
                email: 'luis@acme.com',
                role: {
                  id: '6a4b2c1d-3e5f-4a7b-8c9d-0e1f2a3b4c5d',
                  name: 'Supervisor de obra',
                },
                invitedBy: {
                  id: '1a2b3c4d-5e6f-7a8b-9c0d-1e2f3a4b5c6d',
                  name: 'Ana Pérez',
                  email: 'ana@acme.com',
                },
                expiresAt: '2026-11-29T21:34:25.000Z',
                createdAt: '2026-11-22T21:34:25.000Z',
              },
            ],
          }),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp(
            'Permisos insuficientes o tenant suspendido',
            exForbidden,
          ),
        },
      ),
    },
    '/members/invitations/{id}': {
      delete: opSpec(
        'Members',
        'Cancela una invitación pendiente',
        'Elimina la invitación del tenant activo y deja el enlace inutilizable.',
        true,
        [
          pathUUID(
            'id',
            'ID de la invitación en formato UUID',
            '4a7b8c9d-0e1f-2a3b-4c5d-6e7f8a9b0c1d',
          ),
        ],
        null,
        {
          '204': resp('Invitación cancelada correctamente', null),
          '400': resp('ID de invitación inválido', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp(
            'Permisos insuficientes o tenant suspendido',
            exForbidden,
          ),
          '404': resp(
            'Invitación inexistente o de otro tenant',
            errEx(404, 'NOT_FOUND', 'Invitación no encontrada'),
          ),
        },
      ),
    },
    '/invitations/accept': {
      post: opSpec(
        'Invitations',
        'Acepta una invitación a un tenant',
        'Si el usuario no tiene cuenta previa, la crea con email verificado y sesión iniciada (201). Si ya tiene cuenta, vincula la membresía (200).',
        false,
        null,
        jsonBody(
          objSchema(
            {
              token: strProp(
                'Token de invitación recibido por correo',
                'kZ3v1oQ8mS2pXc7rT9wYbN4hL6jF0dGaE5uI1sVqA8o',
              ),
              name: strProp(
                'Nombre completo (requerido si no tiene cuenta previa)',
                'Luis Soto',
                { minLength: 2, maxLength: 120 },
              ),
              password: strProp(
                'Contraseña (requerida si no tiene cuenta previa, 12-128 caracteres)',
                'obraflow-2026-segura',
                { minLength: 12, maxLength: 128 },
              ),
            },
            ['token'],
            {
              token: 'kZ3v1oQ8mS2pXc7rT9wYbN4hL6jF0dGaE5uI1sVqA8o',
              name: 'Luis Soto',
              password: 'obraflow-2026-segura',
            },
          ),
          true,
        ),
        {
          '200': resp('Membresía vinculada a cuenta existente', {
            tenantId: '9b2e7d4a-1c3b-4a5f-8d9e-0a1b2c3d4e5f',
            tenantName: 'ACME Construcciones',
          }),
          '201': resp('Cuenta creada y sesión iniciada', exSession),
          '400': respExamples(
            'Token inválido o caducado, o faltan datos requeridos',
            {
              TOKEN_INVALID: respNamed(
                'Token inválido o ya usado',
                errEx(400, 'TOKEN_INVALID', 'El enlace no es válido'),
              ),
              TOKEN_EXPIRED: respNamed(
                'Token caducado',
                errEx(
                  400,
                  'TOKEN_EXPIRED',
                  'El enlace ha caducado; solicita una nueva invitación',
                ),
              ),
              VALIDATION_ERROR: respNamed(
                'Faltan nombre o contraseña para cuenta nueva',
                errEx(
                  400,
                  'VALIDATION_ERROR',
                  'El nombre y la contraseña son requeridos para crear tu cuenta',
                ),
              ),
            },
          ),
          '403': resp('Tenant suspendido', exSuspended),
        },
      ),
    },
  };
}

export function platformBranchPaths(): M {
  const platformDetailEx = {
    id: '6a4b2c1d-3e5f-4a7b-8c9d-0e1f2a3b4c5d',
    name: 'Constructora Beta',
    status: 'suspended',
    suspendedAt: '2026-11-22T22:00:00.000Z',
    createdAt: '2026-11-22T21:34:25.000Z',
    updatedAt: '2026-11-22T22:00:00.000Z',
  };

  return {
    '/platform/tenants': {
      get: opSpec(
        'Platform',
        'Lista todos los tenants de la plataforma',
        'Devuelve todos los tenants con id, name, status, memberCount y createdAt. Soporta filtrado por estado y búsqueda por nombre con paginación.',
        true,
        [
          ...pageQueryParams(),
          queryParam('status', 'Filtrar por estado del tenant', {
            type: 'string',
            enum: ['active', 'suspended'],
            example: 'active',
          }),
          queryParam('search', 'Búsqueda parcial en nombre del tenant', {
            type: 'string',
            example: 'Constructora Beta',
          }),
        ],
        null,
        {
          '200': resp('Listado de tenants y metadatos de paginación', {
            data: [
              {
                id: '6a4b2c1d-3e5f-4a7b-8c9d-0e1f2a3b4c5d',
                name: 'Constructora Beta',
                status: 'active',
                memberCount: 3,
                createdAt: '2026-11-22T21:34:25.000Z',
              },
            ],
            meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
          }),
          '400': resp('Parámetros de consulta inválidos', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp(
            'Acceso exclusivo para administradores de plataforma',
            errEx(
              403,
              'FORBIDDEN',
              'Acceso exclusivo para administradores de plataforma',
            ),
          ),
        },
      ),
      post: opSpec(
        'Platform',
        'Crea un tenant asistido',
        'Crea un nuevo tenant con sus 3 roles de sistema y sucursal Casa Matriz, y genera una invitación owner (TTL 7 días).',
        true,
        null,
        jsonBody(
          objSchema(
            {
              name: strProp(
                'Nombre de la empresa o tenant',
                'Constructora Beta',
                { minLength: 2, maxLength: 120 },
              ),
              ownerEmail: strProp(
                'Email del nuevo propietario del tenant',
                'owner@beta.com',
                { format: 'email' },
              ),
            },
            ['name', 'ownerEmail'],
            { name: 'Constructora Beta', ownerEmail: 'owner@beta.com' },
          ),
          true,
        ),
        {
          '201': resp('Tenant e invitación creados exitosamente', {
            tenant: {
              id: '6a4b2c1d-3e5f-4a7b-8c9d-0e1f2a3b4c5d',
              name: 'Constructora Beta',
              status: 'active',
            },
            invitation: {
              id: '4a7b8c9d-0e1f-2a3b-4c5d-6e7f8a9b0c1d',
              email: 'owner@beta.com',
              expiresAt: '2026-11-29T21:34:25.000Z',
            },
          }),
          '400': resp('Cuerpo inválido', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp(
            'Acceso exclusivo para administradores de plataforma',
            errEx(
              403,
              'FORBIDDEN',
              'Acceso exclusivo para administradores de plataforma',
            ),
          ),
        },
      ),
    },
    '/platform/tenants/{id}/suspend': {
      post: opSpec(
        'Platform',
        'Suspende un tenant de la plataforma',
        'Cambia el estado del tenant a suspended (idempotente). Falla con 409 si el superadmin es miembro del tenant.',
        true,
        [
          pathUUID(
            'id',
            'ID del tenant en formato UUID',
            '6a4b2c1d-3e5f-4a7b-8c9d-0e1f2a3b4c5d',
          ),
        ],
        null,
        {
          '200': resp('Tenant suspendido exitosamente', platformDetailEx),
          '400': resp('ID inválido', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp(
            'Acceso exclusivo para administradores de plataforma',
            exForbidden,
          ),
          '404': resp(
            'Tenant no encontrado',
            errEx(404, 'NOT_FOUND', 'Tenant no encontrado'),
          ),
          '409': resp(
            'No se puede suspender el propio tenant',
            errEx(
              409,
              'SELF_TENANT_SUSPEND',
              'No puedes suspender un tenant del que eres miembro',
            ),
          ),
        },
      ),
    },
    '/platform/tenants/{id}/reactivate': {
      post: opSpec(
        'Platform',
        'Reactiva un tenant suspendido',
        'Cambia el estado del tenant a active y limpia suspendedAt (idempotente).',
        true,
        [
          pathUUID(
            'id',
            'ID del tenant en formato UUID',
            '6a4b2c1d-3e5f-4a7b-8c9d-0e1f2a3b4c5d',
          ),
        ],
        null,
        {
          '200': resp('Tenant reactivado exitosamente', {
            id: platformDetailEx['id'],
            name: 'Constructora Beta',
            status: 'active',
            suspendedAt: null,
            createdAt: platformDetailEx['createdAt'],
            updatedAt: platformDetailEx['updatedAt'],
          }),
          '400': resp('ID inválido', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp(
            'Acceso exclusivo para administradores de plataforma',
            exForbidden,
          ),
          '404': resp(
            'Tenant no encontrado',
            errEx(404, 'NOT_FOUND', 'Tenant no encontrado'),
          ),
        },
      ),
    },
    '/branches': {
      get: opSpec(
        'Branches',
        'Lista las sucursales del tenant',
        'Devuelve la lista paginada de sucursales del tenant activo, con filtro por estado y búsqueda por nombre o código.',
        true,
        [
          ...pageQueryParams(),
          queryParam('status', 'Filtrar por estado', {
            type: 'string',
            enum: ['active', 'inactive'],
            example: 'active',
          }),
          queryParam('search', 'Búsqueda parcial en nombre o código', {
            type: 'string',
            example: 'Norte',
          }),
        ],
        null,
        {
          '200': resp('Lista paginada de sucursales', {
            data: [exBranch],
            meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
          }),
          '400': resp('Parámetros inválidos', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp(
            'Permisos insuficientes o tenant suspendido',
            exForbidden,
          ),
        },
      ),
      post: opSpec(
        'Branches',
        'Crea una nueva sucursal en el tenant',
        'Registra una sucursal con nombre y código único dentro del tenant.',
        true,
        null,
        jsonBody(
          objSchema(
            {
              name: strProp(
                'Nombre descriptivo de la sucursal (2-120 caracteres)',
                'Sucursal Regional Norte',
                { minLength: 2, maxLength: 120 },
              ),
              code: strProp(
                'Código alfanumérico único en mayúsculas (2-20 caracteres)',
                'SUC-NORTE',
                { minLength: 2, maxLength: 20 },
              ),
              address: strProp('Dirección física', 'Calle 80 # 45-12', {
                nullable: true,
              }),
              city: strProp('Ciudad', 'Barranquilla', { nullable: true }),
              phone: strProp('Teléfono', '+57 315 9876543', { nullable: true }),
              email: strProp('Correo electrónico', 'norte@constructora.com', {
                nullable: true,
              }),
            },
            ['name', 'code'],
            {
              name: 'Sucursal Regional Norte',
              code: 'SUC-NORTE',
              address: 'Calle 80 # 45-12',
              city: 'Barranquilla',
              phone: '+57 315 9876543',
              email: 'norte@constructora.com',
            },
          ),
          true,
        ),
        {
          '201': resp('Sucursal creada exitosamente', exBranch),
          '400': resp('Cuerpo inválido', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp('Sin permiso branches.manage', exForbidden),
          '409': resp(
            'Código duplicado',
            errEx(
              409,
              'BRANCH_CODE_ALREADY_EXISTS',
              'Ya existe una sucursal con ese código',
            ),
          ),
        },
      ),
    },
    '/branches/{id}': {
      get: opSpec(
        'Branches',
        'Obtiene el detalle de una sucursal',
        'Devuelve los datos completos de una sucursal perteneciente al tenant activo.',
        true,
        [
          pathUUID(
            'id',
            'ID de la sucursal en formato UUID',
            'b3f6a27e-8c31-4d1a-96e5-79a83d735012',
          ),
        ],
        null,
        {
          '200': resp('Detalle de la sucursal', exBranch),
          '400': resp('ID inválido', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp('Sin permiso branches.view', exForbidden),
          '404': resp(
            'Sucursal no encontrada',
            errEx(404, 'NOT_FOUND', 'La sucursal no existe'),
          ),
        },
      ),
      patch: opSpec(
        'Branches',
        'Actualiza una sucursal',
        'Modifica los campos editables de la sucursal. No permite desactivar la sucursal por defecto.',
        true,
        [
          pathUUID(
            'id',
            'ID de la sucursal en formato UUID',
            'b3f6a27e-8c31-4d1a-96e5-79a83d735012',
          ),
        ],
        jsonBody(
          objSchema(
            {
              name: strProp('Nombre', 'Sucursal Norte Modificada'),
              code: strProp('Código', 'SUC-NORTE'),
              status: strProp('Estado operativo', 'active', {
                enum: ['active', 'inactive'],
              }),
              address: strProp('Dirección', 'Calle 80 # 45-12', {
                nullable: true,
              }),
              city: strProp('Ciudad', 'Barranquilla', { nullable: true }),
              phone: strProp('Teléfono', '+57 315 9876543', { nullable: true }),
              email: strProp('Email', 'norte@constructora.com', {
                nullable: true,
              }),
            },
            null,
            { name: 'Sucursal Norte Modificada', status: 'active' },
          ),
          true,
        ),
        {
          '200': resp('Sucursal actualizada', exBranch),
          '400': resp('Cuerpo o ID inválido', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp('Sin permiso branches.manage', exForbidden),
          '404': resp(
            'Sucursal no encontrada',
            errEx(404, 'NOT_FOUND', 'La sucursal no existe'),
          ),
          '409': respExamples('Conflicto de código o sucursal predeterminada', {
            BRANCH_CODE_ALREADY_EXISTS: respNamed(
              'Código duplicado',
              errEx(
                409,
                'BRANCH_CODE_ALREADY_EXISTS',
                'Ya existe una sucursal con ese código',
              ),
            ),
            CANNOT_DEACTIVATE_DEFAULT_BRANCH: respNamed(
              'Desactivar predeterminada',
              errEx(
                409,
                'CANNOT_DEACTIVATE_DEFAULT_BRANCH',
                'No se puede desactivar la sucursal por defecto',
              ),
            ),
          }),
        },
      ),
      delete: opSpec(
        'Branches',
        'Elimina una sucursal',
        'Elimina físicamente una sucursal secundaria sin registros asociados.',
        true,
        [
          pathUUID(
            'id',
            'ID de la sucursal en formato UUID',
            'b3f6a27e-8c31-4d1a-96e5-79a83d735012',
          ),
        ],
        null,
        {
          '204': resp('Sucursal eliminada exitosamente', null),
          '400': resp('ID inválido', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp('Sin permiso branches.manage', exForbidden),
          '404': resp(
            'Sucursal no encontrada',
            errEx(404, 'NOT_FOUND', 'La sucursal no existe'),
          ),
          '409': respExamples('Sucursal por defecto o en uso', {
            CANNOT_DELETE_DEFAULT_BRANCH: respNamed(
              'Sucursal por defecto',
              errEx(
                409,
                'CANNOT_DELETE_DEFAULT_BRANCH',
                'No se puede eliminar la sucursal por defecto',
              ),
            ),
            BRANCH_IN_USE: respNamed(
              'Sucursal en uso',
              errEx(
                409,
                'BRANCH_IN_USE',
                'La sucursal tiene registros asociados y no puede ser eliminada',
              ),
            ),
          }),
        },
      ),
    },
    '/branches/{id}/set-default': {
      post: opSpec(
        'Branches',
        'Establece la sucursal como predeterminada',
        'Promueve la sucursal activa a predeterminada del tenant y desmarca la anterior en una sola transacción.',
        true,
        [
          pathUUID(
            'id',
            'ID de la sucursal en formato UUID',
            'b3f6a27e-8c31-4d1a-96e5-79a83d735012',
          ),
        ],
        null,
        {
          '200': resp('Sucursal establecida como predeterminada', exBranch),
          '400': resp(
            'Sucursal inactiva o ID inválido',
            errEx(
              400,
              'BRANCH_INACTIVE',
              'No se puede establecer como predeterminada una sucursal inactiva',
            ),
          ),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp('Sin permiso branches.manage', exForbidden),
          '404': resp(
            'Sucursal no encontrada',
            errEx(404, 'NOT_FOUND', 'La sucursal no existe'),
          ),
        },
      ),
    },
  };
}

export function crmProjectPaths(): M {
  const contactSchema = objSchema(
    {
      name: strProp('Nombre de la persona de contacto', 'Carlos Mendoza', {
        minLength: 2,
        maxLength: 120,
      }),
      jobTitle: strProp('Cargo', 'Director de Proyectos', { nullable: true }),
      email: strProp('Correo electrónico', 'cmendoza@altavista.com', {
        nullable: true,
      }),
      phone: strProp('Teléfono', '+57 310 9876543', { nullable: true }),
      address: strProp('Dirección', 'Cra 7 # 12-30', { nullable: true }),
      isPrimary: boolProp('Contacto principal del cliente', true),
    },
    ['name'],
    {
      name: 'Carlos Mendoza',
      jobTitle: 'Director de Proyectos',
      isPrimary: true,
    },
  );

  const quoteItemSchema = objSchema(
    {
      category: strProp(
        'Capítulo o rubro de la partida',
        '01 Obras preliminares',
      ),
      description: strProp(
        'Descripción del trabajo o ítem',
        'Cerramiento perimetral de obra en lámina h=2.00m',
      ),
      unit: strProp('Unidad de medida', 'ml', {
        enum: ['m2', 'm3', 'kg', 'ml', 'pza', 'glb', 'ton', 'dia', 'mes'],
      }),
      quantity: intProp('Cantidad en base x100 (150.50 = 15050)', 12000),
      unitPrice: intProp('Precio unitario en centavos (45.00 = 4500)', 3500),
    },
    ['category', 'description', 'unit', 'quantity', 'unitPrice'],
    null,
  );

  const dealStagesEnum = [
    'prospecting',
    'site_visit',
    'budgeting',
    'proposal_sent',
    'negotiation',
    'won',
    'lost',
  ];
  const actTypesEnum = ['call', 'meeting', 'site_visit', 'email', 'note'];

  return {
    '/crm/clients': {
      get: opSpec(
        'CRM Clientes',
        'Lista los clientes del tenant',
        'Devuelve clientes paginados del tenant activo, con filtros por sucursal y estado, y búsqueda por nombre, identificador fiscal o correo.',
        true,
        [
          ...pageQueryParams(),
          queryParam('branchId', 'Filtrar por sucursal', {
            type: 'string',
            format: 'uuid',
          }),
          queryParam('status', 'Filtrar por estado', {
            type: 'string',
            enum: ['active', 'archived'],
            example: 'active',
          }),
          queryParam('search', 'Búsqueda parcial en nombre, taxId o email', {
            type: 'string',
            example: 'Altavista',
          }),
        ],
        null,
        {
          '200': resp('Lista paginada de clientes con su contacto principal', {
            data: [exClient],
            meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
          }),
          '400': resp('Parámetros inválidos', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp('Sin permiso crm.clients.view', exForbidden),
        },
      ),
      post: opSpec(
        'CRM Clientes',
        'Registra un cliente con sus contactos',
        'Crea un cliente en la sucursal indicada o en la predeterminada del tenant. El taxId debe ser único entre clientes activos.',
        true,
        null,
        jsonBody(
          objSchema(
            {
              branchId: strProp(
                'Sucursal (opcional; si se omite usa la predeterminada)',
                'b3f6a27e-8c31-4d1a-96e5-79a83d735012',
                { format: 'uuid' },
              ),
              name: strProp(
                'Nombre del cliente',
                'Inversiones e Inmobiliaria Altavista S.A.',
              ),
              taxId: strProp(
                'RUT/RFC/NIF único entre activos',
                '901.234.567-8',
                { nullable: true },
              ),
              email: strProp('Correo de contacto', 'contacto@altavista.com', {
                nullable: true,
              }),
              phone: strProp('Teléfono', '+57 300 1234567', { nullable: true }),
              address: strProp('Dirección', 'Calle 100 # 15-20', {
                nullable: true,
              }),
              city: strProp('Ciudad', 'Bogotá', { nullable: true }),
              notes: strProp('Notas internas', 'Cliente corporativo', {
                nullable: true,
              }),
              contacts: arrProp('Contactos iniciales', contactSchema, null),
            },
            ['name'],
            {
              name: 'Inversiones e Inmobiliaria Altavista S.A.',
              taxId: '901.234.567-8',
              email: 'contacto@altavista.com',
              city: 'Bogotá',
              contacts: [
                {
                  name: 'Carlos Mendoza',
                  jobTitle: 'Director de Proyectos',
                  isPrimary: true,
                },
              ],
            },
          ),
          true,
        ),
        {
          '201': resp('Cliente creado con su sucursal y contactos', exClient),
          '400': respExamples('Cuerpo inválido o sucursal inactiva', {
            VALIDATION_ERROR: respNamed('Datos inválidos', exValidation),
            BRANCH_INACTIVE: respNamed(
              'Sucursal inactiva',
              errEx(400, 'BRANCH_INACTIVE', 'La sucursal está inactiva'),
            ),
          }),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp('Sin permiso crm.clients.manage', exForbidden),
          '409': resp(
            'taxId duplicado',
            errEx(
              409,
              'TAX_ID_ALREADY_EXISTS',
              'Ya existe un cliente activo con ese identificador fiscal',
            ),
          ),
        },
      ),
    },
    '/crm/clients/{id}': {
      get: opSpec(
        'CRM Clientes',
        'Obtiene el detalle de un cliente',
        'Devuelve el cliente con su sucursal y la lista de contactos.',
        true,
        [
          pathUUID(
            'id',
            'ID del cliente en formato UUID',
            'a1d2c3b4-5e6f-4a7b-8c9d-0e1f2a3b4c5d',
          ),
        ],
        null,
        {
          '200': resp('Detalle del cliente', exClient),
          '400': resp('ID inválido', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp('Sin permiso crm.clients.view', exForbidden),
          '404': resp(
            'Cliente no encontrado',
            errEx(404, 'NOT_FOUND', 'El cliente no existe'),
          ),
        },
      ),
      patch: opSpec(
        'CRM Clientes',
        'Actualiza un cliente',
        'Modifica los datos del cliente, incluido el cambio de sucursal a otra activa del tenant.',
        true,
        [
          pathUUID(
            'id',
            'ID del cliente en formato UUID',
            'a1d2c3b4-5e6f-4a7b-8c9d-0e1f2a3b4c5d',
          ),
        ],
        jsonBody(
          objSchema(
            {
              branchId: strProp(
                'Sucursal',
                'b3f6a27e-8c31-4d1a-96e5-79a83d735012',
                { format: 'uuid' },
              ),
              name: strProp('Nombre', 'Altavista S.A.'),
              taxId: strProp('Tax ID', '901.234.567-8', { nullable: true }),
              phone: strProp('Teléfono', '+57 300 7654321', { nullable: true }),
            },
            null,
            {
              phone: '+57 300 7654321',
              branchId: 'b3f6a27e-8c31-4d1a-96e5-79a83d735012',
            },
          ),
          true,
        ),
        {
          '200': resp('Cliente actualizado', exClient),
          '400': resp('Cuerpo inválido o sucursal inactiva', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp('Sin permiso crm.clients.manage', exForbidden),
          '404': resp(
            'Cliente no encontrado',
            errEx(404, 'NOT_FOUND', 'El cliente no existe'),
          ),
          '409': resp(
            'taxId duplicado',
            errEx(
              409,
              'TAX_ID_ALREADY_EXISTS',
              'Ya existe un cliente activo con ese identificador fiscal',
            ),
          ),
        },
      ),
    },
    '/crm/clients/{id}/contacts': {
      post: opSpec(
        'CRM Clientes',
        'Agrega un contacto al cliente',
        'Crea una persona de contacto. Si se marca como principal, el contacto principal anterior deja de serlo.',
        true,
        [
          pathUUID(
            'id',
            'ID del cliente en formato UUID',
            'a1d2c3b4-5e6f-4a7b-8c9d-0e1f2a3b4c5d',
          ),
        ],
        jsonBody(contactSchema, true),
        {
          '201': resp('Contacto creado', exContact),
          '400': resp('Cuerpo o ID inválido', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp('Sin permiso crm.clients.manage', exForbidden),
          '404': resp(
            'Cliente no encontrado',
            errEx(404, 'NOT_FOUND', 'El cliente no existe'),
          ),
        },
      ),
    },
    '/crm/clients/{id}/contacts/{contactId}': {
      delete: opSpec(
        'CRM Clientes',
        'Elimina un contacto del cliente',
        'Borra físicamente un contacto asociado al cliente indicado.',
        true,
        [
          pathUUID(
            'id',
            'ID del cliente en formato UUID',
            'a1d2c3b4-5e6f-4a7b-8c9d-0e1f2a3b4c5d',
          ),
          pathUUID(
            'contactId',
            'ID del contacto en formato UUID',
            'e5f6a7b8-9c0d-4e1f-a2b3-c4d5e6f7a8b9',
          ),
        ],
        null,
        {
          '204': resp('Contacto eliminado', null),
          '400': resp('ID inválido', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp('Sin permiso crm.clients.manage', exForbidden),
          '404': resp(
            'Cliente o contacto no encontrado',
            errEx(404, 'NOT_FOUND', 'El contacto no existe'),
          ),
        },
      ),
    },
    '/crm/deals': {
      get: opSpec(
        'CRM Tratos',
        'Lista los tratos del tenant',
        'Devuelve tratos paginados con filtros por sucursal, etapa, cliente, responsable y búsqueda en el título.',
        true,
        [
          ...pageQueryParams(),
          queryParam('branchId', 'Filtrar por sucursal', {
            type: 'string',
            format: 'uuid',
          }),
          queryParam('clientId', 'Filtrar por cliente', {
            type: 'string',
            format: 'uuid',
          }),
          queryParam('assignedUserId', 'Filtrar por responsable', {
            type: 'string',
            format: 'uuid',
          }),
          queryParam('stage', 'Filtrar por etapa', {
            type: 'string',
            enum: dealStagesEnum,
          }),
          queryParam('search', 'Búsqueda parcial en el título', {
            type: 'string',
            example: 'Mirador',
          }),
          queryParam('sort', 'Campo de orden', {
            type: 'string',
            enum: ['createdAt', 'estimatedValue', 'expectedCloseDate'],
            default: 'createdAt',
          }),
          queryParam('order', 'Dirección', {
            type: 'string',
            enum: ['asc', 'desc'],
            default: 'desc',
          }),
        ],
        null,
        {
          '200': resp('Lista paginada de tratos', {
            data: [exDeal],
            meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
          }),
          '400': resp('Parámetros inválidos', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp('Sin permiso crm.deals.view', exForbidden),
        },
      ),
      post: opSpec(
        'CRM Tratos',
        'Registra un trato',
        'Crea un trato para un cliente del tenant. Si no se indica sucursal, hereda la del cliente. Una etapa lost exige lostReason.',
        true,
        null,
        jsonBody(
          objSchema(
            {
              clientId: strProp(
                'Cliente al que pertenece el trato',
                'a1d2c3b4-5e6f-4a7b-8c9d-0e1f2a3b4c5d',
                { format: 'uuid' },
              ),
              branchId: strProp(
                'Sucursal responsable (opcional)',
                'b3f6a27e-8c31-4d1a-96e5-79a83d735012',
                { format: 'uuid' },
              ),
              title: strProp(
                'Nombre descriptivo de la oportunidad',
                'Construcción Edificio Mirador',
              ),
              stage: strProp('Etapa del pipeline', 'prospecting', {
                enum: dealStagesEnum,
              }),
              currency: strProp(
                'Código ISO de moneda (3 letras). Por defecto DEFAULT_CURRENCY (COP)',
                'COP',
              ),
              estimatedValue: intProp('Valor estimado en centavos', 250000000),
              expectedCloseDate: strProp(
                'Fecha estimada de cierre (ISO 8601 UTC)',
                '2026-12-31T00:00:00.000Z',
                { nullable: true, format: 'date-time' },
              ),
              assignedUserId: strProp('Miembro responsable comercial', null, {
                nullable: true,
                format: 'uuid',
              }),
              notes: strProp(
                'Notas internas',
                'Cliente solicita cotización llave en mano.',
                { nullable: true },
              ),
              lostReason: strProp(
                'Motivo de pérdida (obligatorio si stage = lost)',
                'Presupuesto fuera de alcance',
              ),
            },
            ['clientId', 'title'],
            {
              clientId: 'a1d2c3b4-5e6f-4a7b-8c9d-0e1f2a3b4c5d',
              title: 'Construcción Edificio Mirador',
              currency: 'COP',
              estimatedValue: 250000000,
              expectedCloseDate: '2026-12-31T00:00:00.000Z',
              notes: 'Cliente solicita cotización llave en mano.',
            },
          ),
          true,
        ),
        {
          '201': resp('Trato creado', exDeal),
          '400': resp(
            'Cuerpo inválido, sucursal inactiva o falta lostReason',
            exValidation,
          ),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp('Sin permiso crm.deals.manage', exForbidden),
          '404': resp(
            'Cliente no encontrado',
            errEx(404, 'NOT_FOUND', 'El cliente no existe'),
          ),
        },
      ),
    },
    '/crm/deals/kanban': {
      get: opSpec(
        'CRM Tratos',
        'Tablero kanban de tratos por etapa',
        'Agrupa los tratos por etapa del pipeline, con conteo y suma del valor estimado por etapa.',
        true,
        [
          queryParam('branchId', 'Filtro opcional por sucursal', {
            type: 'string',
            format: 'uuid',
          }),
        ],
        null,
        {
          '200': resp('Tratos agrupados por etapa', {
            stages: [
              {
                key: 'prospecting',
                name: 'Prospección',
                count: 1,
                totalEstimatedValue: 250000000,
                deals: [exDeal],
              },
            ],
          }),
          '400': resp('Filtro de sucursal inválido', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp('Sin permiso crm.deals.view', exForbidden),
        },
      ),
    },
    '/crm/deals/{id}': {
      get: opSpec(
        'CRM Tratos',
        'Obtiene el detalle de un trato',
        'Devuelve el trato con su cliente y su sucursal.',
        true,
        [
          pathUUID(
            'id',
            'ID del trato en formato UUID',
            'f7a8b9c0-1d2e-4f3a-8b4c-5d6e7f8a9b0c',
          ),
        ],
        null,
        {
          '200': resp('Detalle del trato', exDeal),
          '400': resp('ID inválido', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp('Sin permiso crm.deals.view', exForbidden),
          '404': resp(
            'Trato no encontrado',
            errEx(404, 'NOT_FOUND', 'El trato no existe'),
          ),
        },
      ),
      patch: opSpec(
        'CRM Tratos',
        'Actualiza un trato',
        'Modifica los datos del trato, incluida su sucursal y su cliente.',
        true,
        [
          pathUUID(
            'id',
            'ID del trato en formato UUID',
            'f7a8b9c0-1d2e-4f3a-8b4c-5d6e7f8a9b0c',
          ),
        ],
        jsonBody(
          objSchema(
            {
              title: strProp('Título', 'Construcción Edificio Mirador Fase 2'),
              estimatedValue: intProp('Valor estimado en centavos', 300000000),
              notes: strProp('Notas', 'Actualización de alcance', {
                nullable: true,
              }),
            },
            null,
            {
              title: 'Construcción Edificio Mirador Fase 2',
              estimatedValue: 300000000,
            },
          ),
          true,
        ),
        {
          '200': resp('Trato actualizado', exDeal),
          '400': resp('Cuerpo o ID inválido', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp('Sin permiso crm.deals.manage', exForbidden),
          '404': resp(
            'Trato o cliente no encontrado',
            errEx(404, 'NOT_FOUND', 'El trato no existe'),
          ),
        },
      ),
    },
    '/crm/deals/{id}/stage': {
      post: opSpec(
        'CRM Tratos',
        'Cambia la etapa de un trato',
        'Mueve el trato a otra etapa del pipeline. Pasar a lost exige lostReason de al menos 5 caracteres.',
        true,
        [
          pathUUID(
            'id',
            'ID del trato en formato UUID',
            'f7a8b9c0-1d2e-4f3a-8b4c-5d6e7f8a9b0c',
          ),
        ],
        jsonBody(
          objSchema(
            {
              stage: strProp('Etapa destino', 'negotiation', {
                enum: dealStagesEnum,
              }),
              lostReason: strProp(
                'Motivo de pérdida (obligatorio si stage = lost)',
                'Presupuesto fuera de alcance',
              ),
            },
            ['stage'],
            { stage: 'negotiation' },
          ),
          true,
        ),
        {
          '200': resp('Trato con la nueva etapa', {
            id: exDeal['id'],
            stage: 'lost',
            lostReason: 'Presupuesto fuera de alcance',
          }),
          '400': resp('Etapa inválida o falta lostReason', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp('Sin permiso crm.deals.manage', exForbidden),
          '404': resp(
            'Trato no encontrado',
            errEx(404, 'NOT_FOUND', 'El trato no existe'),
          ),
        },
      ),
    },
    '/crm/deals/{dealId}/quotes': {
      get: opSpec(
        'CRM Cotizaciones',
        'Lista las cotizaciones de un trato',
        'Devuelve las cotizaciones del trato con sus partidas y totales.',
        true,
        [
          pathUUID(
            'dealId',
            'ID del trato en formato UUID',
            'f7a8b9c0-1d2e-4f3a-8b4c-5d6e7f8a9b0c',
          ),
        ],
        null,
        {
          '200': resp('Cotizaciones del trato', { data: [exQuote] }),
          '400': resp('ID de trato inválido', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp('Sin permiso crm.quotes.view', exForbidden),
          '404': resp(
            'Trato no encontrado',
            errEx(404, 'NOT_FOUND', 'El trato no existe'),
          ),
        },
      ),
      post: opSpec(
        'CRM Cotizaciones',
        'Crea una cotización con partidas',
        'Crea una cotización en estado draft para un trato. Calcula totales e impuestos automáticamente.',
        true,
        [
          pathUUID(
            'dealId',
            'ID del trato en formato UUID',
            'f7a8b9c0-1d2e-4f3a-8b4c-5d6e7f8a9b0c',
          ),
        ],
        jsonBody(
          objSchema(
            {
              code: strProp(
                'Código legible único en el tenant',
                'COT-2026-001',
              ),
              currency: strProp(
                'Código ISO de moneda (por defecto DEFAULT_CURRENCY)',
                'COP',
              ),
              taxRate: intProp('Impuesto en base 100 (19% = 1900)', 1900),
              validUntil: strProp(
                'Fecha de validez (ISO 8601 UTC)',
                '2026-12-15T00:00:00.000Z',
                { nullable: true, format: 'date-time' },
              ),
              notes: strProp(
                'Notas o condiciones',
                'Validez de la oferta 30 días calendario.',
                { nullable: true },
              ),
              items: arrProp('Partidas presupuestarias', quoteItemSchema, null),
            },
            ['code', 'items'],
            {
              code: 'COT-2026-001',
              currency: 'COP',
              taxRate: 1900,
              validUntil: '2026-12-15T00:00:00.000Z',
              notes: 'Validez de la oferta 30 días calendario.',
              items: [
                {
                  category: '01 Obras preliminares',
                  description:
                    'Cerramiento perimetral de obra en lámina h=2.00m',
                  unit: 'ml',
                  quantity: 12000,
                  unitPrice: 3500,
                },
              ],
            },
          ),
          true,
        ),
        {
          '201': resp('Cotización creada con sus totales calculados', exQuote),
          '400': resp('Cuerpo o ID inválido', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp('Sin permiso crm.quotes.manage', exForbidden),
          '404': resp(
            'Trato no encontrado',
            errEx(404, 'NOT_FOUND', 'El trato no existe'),
          ),
          '409': resp(
            'Código duplicado',
            errEx(
              409,
              'QUOTE_CODE_ALREADY_EXISTS',
              'Ya existe una cotización con ese código',
            ),
          ),
        },
      ),
    },
    '/crm/quotes/{id}': {
      get: opSpec(
        'CRM Cotizaciones',
        'Obtiene el detalle de una cotización',
        'Devuelve la cotización con sus partidas y totales.',
        true,
        [
          pathUUID(
            'id',
            'ID de la cotización en formato UUID',
            '3c9d8e7f-6a5b-4c3d-9e2f-1a0b9c8d7e6f',
          ),
        ],
        null,
        {
          '200': resp('Detalle de la cotización', exQuote),
          '400': resp('ID inválido', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp('Sin permiso crm.quotes.view', exForbidden),
          '404': resp(
            'Cotización no encontrada',
            errEx(404, 'NOT_FOUND', 'La cotización no existe'),
          ),
        },
      ),
      patch: opSpec(
        'CRM Cotizaciones',
        'Edita una cotización en borrador',
        'Reemplaza los datos y partidas y recalcula los totales. Solo permitido en estado draft.',
        true,
        [
          pathUUID(
            'id',
            'ID de la cotización en formato UUID',
            '3c9d8e7f-6a5b-4c3d-9e2f-1a0b9c8d7e6f',
          ),
        ],
        jsonBody(
          objSchema(
            {
              code: strProp('Código', 'COT-2026-001'),
              taxRate: intProp('Impuesto base 100', 1900),
              notes: strProp('Notas', 'Incluye transporte', { nullable: true }),
              items: arrProp('Partidas actualizadas', quoteItemSchema, null),
            },
            null,
            { taxRate: 1900, notes: 'Incluye transporte' },
          ),
          true,
        ),
        {
          '200': resp('Cotización actualizada', exQuote),
          '400': resp('Cuerpo o ID inválido', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp('Sin permiso crm.quotes.manage', exForbidden),
          '404': resp(
            'Cotización no encontrada',
            errEx(404, 'NOT_FOUND', 'La cotización no existe'),
          ),
          '409': respExamples('No editable o código duplicado', {
            QUOTE_NOT_EDITABLE: respNamed(
              'Cotización no editable',
              errEx(
                409,
                'QUOTE_NOT_EDITABLE',
                'La cotización no es editable en su estado actual',
              ),
            ),
            QUOTE_CODE_ALREADY_EXISTS: respNamed(
              'Código duplicado',
              errEx(
                409,
                'QUOTE_CODE_ALREADY_EXISTS',
                'Ya existe una cotización con ese código',
              ),
            ),
          }),
        },
      ),
    },
    '/crm/quotes/{id}/status': {
      post: opSpec(
        'CRM Cotizaciones',
        'Cambia el estado de una cotización',
        'Envía (draft -> sent), aprueba o rechaza (sent -> approved o rejected). Al aprobar, actualiza el estimatedValue del trato.',
        true,
        [
          pathUUID(
            'id',
            'ID de la cotización en formato UUID',
            '3c9d8e7f-6a5b-4c3d-9e2f-1a0b9c8d7e6f',
          ),
        ],
        jsonBody(
          objSchema(
            {
              status: strProp('Nuevo estado', 'sent', {
                enum: ['sent', 'approved', 'rejected'],
              }),
            },
            ['status'],
            { status: 'sent' },
          ),
          true,
        ),
        {
          '200': resp('Cotización con el nuevo estado', {
            id: exQuote['id'],
            status: 'approved',
            total: exQuote['total'],
          }),
          '400': resp('Estado inválido', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp('Sin permiso crm.quotes.manage', exForbidden),
          '404': resp(
            'Cotización no encontrada',
            errEx(404, 'NOT_FOUND', 'La cotización no existe'),
          ),
          '409': resp(
            'Transición de estado no permitida',
            errEx(
              409,
              'QUOTE_INVALID_STATUS_TRANSITION',
              'No se puede pasar una cotización de draft a approved',
            ),
          ),
        },
      ),
    },
    '/crm/activities': {
      get: opSpec(
        'CRM Actividades',
        'Lista la bitácora de actividades comerciales',
        'Devuelve las actividades paginadas ordenadas por fecha programada.',
        true,
        [
          ...pageQueryParams(),
          queryParam('dealId', 'Filtrar por trato', {
            type: 'string',
            format: 'uuid',
          }),
          queryParam('clientId', 'Filtrar por cliente', {
            type: 'string',
            format: 'uuid',
          }),
          queryParam('userId', 'Filtrar por usuario responsable', {
            type: 'string',
            format: 'uuid',
          }),
          queryParam('type', 'Filtrar por tipo', {
            type: 'string',
            enum: actTypesEnum,
          }),
          queryParam('status', 'Filtrar por estado', {
            type: 'string',
            enum: ['pending', 'completed'],
          }),
        ],
        null,
        {
          '200': resp('Lista paginada de actividades', {
            data: [exActivity],
            meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
          }),
          '400': resp('Parámetros inválidos', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp('Sin permiso crm.activities.view', exForbidden),
        },
      ),
      post: opSpec(
        'CRM Actividades',
        'Registra una actividad comercial',
        'Crea una actividad vinculada a cliente o trato. Llamadas, reuniones y visitas requieren scheduledAt.',
        true,
        null,
        jsonBody(
          objSchema(
            {
              dealId: strProp(
                'Trato vinculado (opcional si hay clientId)',
                'f7a8b9c0-1d2e-4f3a-8b4c-5d6e7f8a9b0c',
                { format: 'uuid' },
              ),
              clientId: strProp(
                'Cliente vinculado (hereda el del trato si se omite)',
                'a1d2c3b4-5e6f-4a7b-8c9d-0e1f2a3b4c5d',
                { format: 'uuid' },
              ),
              type: strProp('Tipo de actividad', 'site_visit', {
                enum: actTypesEnum,
              }),
              title: strProp(
                'Título breve',
                'Visita de levantamiento topográfico',
              ),
              description: strProp(
                'Minuta o detalle',
                'Reunión en terreno con ingeniero de suelos',
                { nullable: true },
              ),
              scheduledAt: strProp(
                'Fecha programada ISO 8601 UTC (obligatoria para call/meeting/site_visit)',
                '2026-12-05T14:00:00.000Z',
                { nullable: true, format: 'date-time' },
              ),
            },
            ['type', 'title'],
            {
              dealId: 'f7a8b9c0-1d2e-4f3a-8b4c-5d6e7f8a9b0c',
              type: 'site_visit',
              title: 'Visita de levantamiento topográfico',
              description: 'Reunión en terreno con ingeniero de suelos',
              scheduledAt: '2026-12-05T14:00:00.000Z',
            },
          ),
          true,
        ),
        {
          '201': resp('Actividad registrada como pendiente', exActivity),
          '400': resp(
            'Cuerpo inválido o sin clientId ni dealId',
            errEx(
              400,
              'VALIDATION_ERROR',
              'La actividad debe vincularse a un cliente o a un trato',
            ),
          ),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp('Sin permiso crm.activities.manage', exForbidden),
          '404': resp(
            'Trato o cliente no encontrado',
            errEx(404, 'NOT_FOUND', 'El trato no existe'),
          ),
        },
      ),
    },
    '/crm/activities/{id}/complete': {
      post: opSpec(
        'CRM Actividades',
        'Marca una actividad como completada',
        'Fija completedAt con la fecha actual y guarda las notas de conclusión.',
        true,
        [
          pathUUID(
            'id',
            'ID de la actividad en formato UUID',
            '9b8a7c6d-5e4f-4a3b-9c2d-1e0f9a8b7c6d',
          ),
        ],
        jsonBody(
          objSchema(
            {
              resultNotes: strProp(
                'Notas de conclusión de la actividad',
                'Terreno verificado; se requiere muro de contención en linderos sur.',
                { nullable: true },
              ),
            },
            null,
            {
              resultNotes:
                'Terreno verificado; se requiere muro de contención en linderos sur.',
            },
          ),
          false,
        ),
        {
          '200': resp('Actividad completada', {
            id: exActivity['id'],
            completedAt: '2026-12-05T16:30:00.000Z',
            resultNotes:
              'Terreno verificado; se requiere muro de contención en linderos sur.',
          }),
          '400': resp('ID o cuerpo inválido', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp('Sin permiso crm.activities.manage', exForbidden),
          '404': resp(
            'Actividad no encontrada',
            errEx(404, 'NOT_FOUND', 'La actividad no existe'),
          ),
          '409': resp(
            'La actividad ya está completada',
            errEx(
              409,
              'ACTIVITY_ALREADY_COMPLETED',
              'La actividad ya está completada',
            ),
          ),
        },
      ),
    },
    '/crm/activities/{id}': {
      delete: opSpec(
        'CRM Actividades',
        'Elimina una actividad',
        'Borra la actividad de la bitácora.',
        true,
        [
          pathUUID(
            'id',
            'ID de la actividad en formato UUID',
            '9b8a7c6d-5e4f-4a3b-9c2d-1e0f9a8b7c6d',
          ),
        ],
        null,
        {
          '204': resp('Actividad eliminada', null),
          '400': resp('ID inválido', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp('Sin permiso crm.activities.manage', exForbidden),
          '404': resp(
            'Actividad no encontrada',
            errEx(404, 'NOT_FOUND', 'La actividad no existe'),
          ),
        },
      ),
    },
    '/crm/deals/{id}/convert-to-project': {
      post: opSpec(
        'CRM Proyectos',
        'Convierte un trato ganado en obra',
        'Crea el proyecto con la sucursal, cliente y presupuesto de la cotización aprobada, transfiere sus partidas y enlaza el trato en stage won.',
        true,
        [
          pathUUID(
            'id',
            'ID del trato en formato UUID',
            'f7a8b9c0-1d2e-4f3a-8b4c-5d6e7f8a9b0c',
          ),
        ],
        jsonBody(
          objSchema(
            {
              projectCode: strProp(
                'Código único del proyecto en el tenant',
                'OBRA-2026-001',
              ),
              projectName: strProp(
                'Nombre del proyecto (por defecto, el título del trato)',
                'Edificio Residencial Altavista',
              ),
              startDate: strProp(
                'Fecha de inicio programada (ISO 8601 UTC)',
                '2027-01-15T00:00:00.000Z',
                { nullable: true, format: 'date-time' },
              ),
              estimatedEndDate: strProp(
                'Fecha estimada de término (ISO 8601 UTC)',
                '2027-12-20T00:00:00.000Z',
                { nullable: true, format: 'date-time' },
              ),
            },
            ['projectCode'],
            {
              projectCode: 'OBRA-2026-001',
              projectName: 'Edificio Residencial Altavista',
              startDate: '2027-01-15T00:00:00.000Z',
              estimatedEndDate: '2027-12-20T00:00:00.000Z',
            },
          ),
          true,
        ),
        {
          '201': resp('Obra creada a partir del trato', {
            project: exProject,
            deal: {
              id: 'f7a8b9c0-1d2e-4f3a-8b4c-5d6e7f8a9b0c',
              stage: 'won',
              projectId: exProject['id'],
            },
          }),
          '400': resp(
            'El trato no tiene cotización aprobada',
            errEx(
              400,
              'NO_APPROVED_QUOTE',
              'El trato no tiene una cotización aprobada',
            ),
          ),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp('Falta crm.deals.manage o projects.create', exForbidden),
          '404': resp(
            'Trato no encontrado',
            errEx(404, 'NOT_FOUND', 'El trato no existe'),
          ),
          '409': resp(
            'El trato ya fue convertido',
            errEx(
              409,
              'DEAL_ALREADY_CONVERTED',
              'El trato ya fue convertido a un proyecto',
            ),
          ),
        },
      ),
    },
    '/crm/projects/{id}': {
      get: opSpec(
        'CRM Proyectos',
        'Obtiene el detalle de una obra',
        'Devuelve el proyecto generado por la conversión de un trato, con su sucursal, presupuesto inicial y cantidad de partidas base.',
        true,
        [
          pathUUID(
            'id',
            'ID del proyecto en formato UUID',
            'd1e2f3a4-b5c6-4d7e-8f90-1a2b3c4d5e6f',
          ),
        ],
        null,
        {
          '200': resp('Detalle del proyecto', exProject),
          '400': resp('ID inválido', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp('Sin permiso projects.view', exForbidden),
          '404': resp(
            'Proyecto no encontrado',
            errEx(404, 'NOT_FOUND', 'El proyecto no existe'),
          ),
        },
      ),
    },
    '/crm/projects/{id}/budget': {
      get: opSpec(
        'CRM Proyectos',
        'Obtiene el presupuesto base de una obra',
        'Devuelve las partidas de presupuesto heredadas de la cotización aprobada.',
        true,
        [
          pathUUID(
            'id',
            'ID del proyecto en formato UUID',
            'd1e2f3a4-b5c6-4d7e-8f90-1a2b3c4d5e6f',
          ),
        ],
        null,
        {
          '200': resp('Presupuesto base del proyecto', {
            projectId: exProject['id'],
            code: exProject['code'],
            currency: exProject['currency'],
            initialBudget: exProject['initialBudget'],
            budgetItems: [
              {
                id: 'e1f2a3b4-c5d6-4e7f-8a90-1b2c3d4e5f60',
                position: 1,
                category: '01 Obras preliminares',
                description: 'Cerramiento perimetral de obra en lámina h=2.00m',
                unit: 'ml',
                quantity: 12000,
                unitPrice: 3500,
                totalPrice: 420000,
              },
            ],
          }),
          '400': resp('ID inválido', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp('Sin permiso projects.view', exForbidden),
          '404': resp(
            'Proyecto no encontrado',
            errEx(404, 'NOT_FOUND', 'El proyecto no existe'),
          ),
        },
      ),
    },
    '/crm/deals/{dealId}/survey': {
      get: opSpec(
        'CRM Levantamiento Técnico',
        'Obtiene el levantamiento técnico de un trato',
        'Devuelve la fecha programada, notas de diagnóstico y galería fotográfica asociada al trato.',
        true,
        [
          pathUUID(
            'dealId',
            'ID del trato en formato UUID',
            'f7a8b9c0-1d2e-4f3a-8b4c-5d6e7f8a9b0c',
          ),
        ],
        null,
        {
          '200': resp('Levantamiento técnico del trato', exSurvey),
          '400': resp('ID inválido', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp('Sin permiso crm.deals.view', exForbidden),
          '404': resp(
            'Trato no encontrado',
            errEx(404, 'NOT_FOUND', 'El trato no existe'),
          ),
        },
      ),
      put: opSpec(
        'CRM Levantamiento Técnico',
        'Guarda o actualiza el levantamiento técnico de un trato',
        'Actualiza fecha de visita y notas de diagnóstico. Si moveToSiteVisit es true y el trato está en prospecting, lo mueve a site_visit.',
        true,
        [
          pathUUID(
            'dealId',
            'ID del trato en formato UUID',
            'f7a8b9c0-1d2e-4f3a-8b4c-5d6e7f8a9b0c',
          ),
        ],
        jsonBody(
          objSchema(
            {
              visitDate: strProp(
                'Fecha de visita técnica (YYYY-MM-DD)',
                '2026-11-25',
                { nullable: true },
              ),
              notes: strProp(
                'Notas y diagnóstico técnico (HTML o texto)',
                '<p>Medidas verificadas en sitio.</p>',
                { nullable: true },
              ),
              moveToSiteVisit: boolProp(
                'Mover el trato a etapa site_visit si está en prospecting',
                true,
              ),
            },
            null,
            {
              visitDate: '2026-11-25',
              notes: '<p>Medidas verificadas en sitio.</p>',
              moveToSiteVisit: true,
            },
          ),
          true,
        ),
        {
          '200': resp('Levantamiento técnico guardado', exSurvey),
          '400': resp('Datos o ID inválido', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp('Sin permiso crm.deals.manage', exForbidden),
          '404': resp(
            'Trato no encontrado',
            errEx(404, 'NOT_FOUND', 'El trato no existe'),
          ),
        },
      ),
    },
    '/crm/deals/{dealId}/survey/photos': {
      post: opSpec(
        'CRM Levantamiento Técnico',
        'Sube una fotografía al levantamiento técnico',
        'Recibe multipart/form-data con campos file (JPEG/PNG/WebP <= 2MB), area (Cocina|Baño|Pisos|Fachada|General) y caption opcional.',
        true,
        [
          pathUUID(
            'dealId',
            'ID del trato en formato UUID',
            'f7a8b9c0-1d2e-4f3a-8b4c-5d6e7f8a9b0c',
          ),
        ],
        {
          required: true,
          content: {
            'multipart/form-data': {
              schema: objSchema(
                {
                  file: {
                    type: 'string',
                    format: 'binary',
                    description: 'Imagen JPEG, PNG o WebP (máx 2 MB)',
                  },
                  area: strProp('Área del levantamiento', 'Cocina', {
                    enum: ['Cocina', 'Baño', 'Pisos', 'Fachada', 'General'],
                  }),
                  caption: strProp(
                    'Descripción opcional',
                    'Estado actual - Cocina',
                  ),
                },
                ['file', 'area'],
                null,
              ),
            },
          },
        },
        {
          '201': resp('Fotografía agregada al levantamiento', exSurveyPhoto),
          '400': resp('Archivo, formato o área inválida', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp('Sin permiso crm.deals.manage', exForbidden),
          '404': resp(
            'Trato no encontrado',
            errEx(404, 'NOT_FOUND', 'El trato no existe'),
          ),
        },
      ),
    },
    '/crm/deals/{dealId}/survey/photos/{photoId}': {
      delete: opSpec(
        'CRM Levantamiento Técnico',
        'Elimina una fotografía del levantamiento',
        'Elimina permanentemente la fotografía del levantamiento técnico del trato.',
        true,
        [
          pathUUID(
            'dealId',
            'ID del trato en formato UUID',
            'f7a8b9c0-1d2e-4f3a-8b4c-5d6e7f8a9b0c',
          ),
          pathUUID(
            'photoId',
            'ID de la fotografía en formato UUID',
            '8f1e2d3c-4b5a-6978-9012-abcdef123456',
          ),
        ],
        null,
        {
          '204': resp('Fotografía eliminada', null),
          '400': resp('ID inválido', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp('Sin permiso crm.deals.manage', exForbidden),
          '404': resp(
            'Fotografía no encontrada',
            errEx(404, 'NOT_FOUND', 'La fotografía no existe'),
          ),
        },
      ),
    },
    '/crm/deals/{dealId}/survey/photos/{photoId}/file': {
      get: opSpec(
        'CRM Levantamiento Técnico',
        'Descarga el archivo binario de una fotografía',
        'Devuelve la imagen original almacenada en el levantamiento técnico con su Content-Type.',
        true,
        [
          pathUUID(
            'dealId',
            'ID del trato en formato UUID',
            'f7a8b9c0-1d2e-4f3a-8b4c-5d6e7f8a9b0c',
          ),
          pathUUID(
            'photoId',
            'ID de la fotografía en formato UUID',
            '8f1e2d3c-4b5a-6978-9012-abcdef123456',
          ),
        ],
        null,
        {
          '200': { description: 'Archivo binario de imagen (JPEG/PNG/WebP)' },
          '400': resp('ID inválido', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp('Sin permiso crm.deals.view', exForbidden),
          '404': resp(
            'Fotografía no encontrada',
            errEx(404, 'NOT_FOUND', 'La fotografía no existe'),
          ),
        },
      ),
    },
    '/designs': {
      get: opSpec(
        'Diseño',
        'Lista los proyectos de diseño del tenant',
        'Devuelve los proyectos de diseño con sus versiones, espacios, módulos y despiece.',
        true,
        [
          queryParam('dealId', 'Filtrar por trato CRM', {
            type: 'string',
            format: 'uuid',
          }),
          queryParam('search', 'Búsqueda por proyecto, cliente o dirección', {
            type: 'string',
          }),
        ],
        null,
        {
          '200': resp('Lista de proyectos de diseño', {
            data: [exDesignProject],
          }),
          '400': resp('Filtro inválido', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp('Sin permiso crm.deals.view', exForbidden),
        },
      ),
      post: opSpec(
        'Diseño',
        'Crea un proyecto de diseño',
        'Crea un nuevo proyecto de diseño opcionalmente vinculado a un trato CRM (leadId).',
        true,
        null,
        jsonBody(
          objSchema(
            {
              id: strProp(
                'UUID opcional generado por cliente',
                '11111111-1111-4111-8111-111111111111',
                { format: 'uuid' },
              ),
              leadId: strProp(
                'UUID del trato CRM o referencia',
                'f7a8b9c0-1d2e-4f3a-8b4c-5d6e7f8a9b0c',
              ),
              projectName: strProp(
                'Nombre del proyecto de diseño',
                'Diseño Cocina - Mariana Silva',
              ),
              clientName: strProp('Nombre del cliente', 'Mariana Silva'),
              clientPhone: strProp('Teléfono de contacto', '+57 310 456 7890'),
              clientAddress: strProp(
                'Dirección de la obra',
                'Calle 127 # 15-40',
              ),
              activeVersionId: strProp('ID de la versión activa', 'ver_01_v1'),
              versions: {
                type: 'array',
                description:
                  'Arreglo de versiones con espacios, módulos y despiece',
              },
            },
            ['projectName', 'clientName'],
            null,
          ),
          true,
        ),
        {
          '201': resp('Proyecto de diseño creado', exDesignProject),
          '400': resp('Datos inválidos', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp('Sin permiso crm.deals.manage', exForbidden),
          '404': resp(
            'Trato asociado no encontrado',
            errEx(404, 'NOT_FOUND', 'El trato asociado no existe'),
          ),
        },
      ),
    },
    '/designs/{id}': {
      get: opSpec(
        'Diseño',
        'Obtiene un proyecto de diseño',
        'Devuelve el proyecto de diseño completo por ID.',
        true,
        [
          pathUUID(
            'id',
            'ID del proyecto de diseño',
            '11111111-1111-4111-8111-111111111111',
          ),
        ],
        null,
        {
          '200': resp('Detalle del proyecto de diseño', exDesignProject),
          '400': resp('ID inválido', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp('Sin permiso crm.deals.view', exForbidden),
          '404': resp(
            'Proyecto no encontrado',
            errEx(404, 'NOT_FOUND', 'El proyecto de diseño no existe'),
          ),
        },
      ),
      put: opSpec(
        'Diseño',
        'Actualiza un proyecto de diseño',
        'Actualiza metadatos, versión activa, espacios, módulos, materiales y aprobaciones.',
        true,
        [
          pathUUID(
            'id',
            'ID del proyecto de diseño',
            '11111111-1111-4111-8111-111111111111',
          ),
        ],
        jsonBody(
          objSchema(
            {
              leadId: strProp(
                'UUID del trato CRM o referencia',
                'f7a8b9c0-1d2e-4f3a-8b4c-5d6e7f8a9b0c',
              ),
              projectName: strProp(
                'Nombre del proyecto de diseño',
                'Diseño Cocina - Mariana Silva',
              ),
              clientName: strProp('Nombre del cliente', 'Mariana Silva'),
              clientPhone: strProp('Teléfono de contacto', '+57 310 456 7890'),
              clientAddress: strProp(
                'Dirección de la obra',
                'Calle 127 # 15-40',
              ),
              activeVersionId: strProp('ID de la versión activa', 'ver_01_v1'),
              versions: { type: 'array', description: 'Arreglo de versiones' },
            },
            ['projectName', 'clientName'],
            null,
          ),
          true,
        ),
        {
          '200': resp('Proyecto de diseño actualizado', exDesignProject),
          '400': resp('Datos o ID inválido', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp('Sin permiso crm.deals.manage', exForbidden),
          '404': resp(
            'Proyecto no encontrado',
            errEx(404, 'NOT_FOUND', 'El proyecto de diseño no existe'),
          ),
        },
      ),
      delete: opSpec(
        'Diseño',
        'Elimina un proyecto de diseño',
        'Elimina permanentemente el proyecto de diseño.',
        true,
        [
          pathUUID(
            'id',
            'ID del proyecto de diseño',
            '11111111-1111-4111-8111-111111111111',
          ),
        ],
        null,
        {
          '204': resp('Proyecto eliminado', null),
          '400': resp('ID inválido', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp('Sin permiso crm.deals.manage', exForbidden),
          '404': resp(
            'Proyecto no encontrado',
            errEx(404, 'NOT_FOUND', 'El proyecto de diseño no existe'),
          ),
        },
      ),
    },
    '/designs/{id}/photos': {
      post: opSpec(
        'Diseño',
        'Sube una fotografía o plano al proyecto de diseño',
        'Recibe multipart/form-data con campo file (JPEG/PNG/WebP <= 2MB) y devuelve el ID y URL protegida para incrustar en el espacio.',
        true,
        [
          pathUUID(
            'id',
            'ID del proyecto de diseño',
            '11111111-1111-4111-8111-111111111111',
          ),
        ],
        {
          required: true,
          content: {
            'multipart/form-data': {
              schema: objSchema(
                {
                  file: {
                    type: 'string',
                    format: 'binary',
                    description: 'Imagen JPEG, PNG o WebP (máx 2 MB)',
                  },
                },
                ['file'],
                null,
              ),
            },
          },
        },
        {
          '201': resp('Imagen cargada', {
            id: '22222222-2222-4222-8222-222222222222',
            designId: '11111111-1111-4111-8111-111111111111',
            url: '/designs/11111111-1111-4111-8111-111111111111/photos/22222222-2222-4222-8222-222222222222/file',
            contentType: 'image/jpeg',
            fileSize: 184320,
            createdAt: '2026-12-08T15:00:00Z',
          }),
          '400': resp('Archivo o formato inválido', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp('Sin permiso crm.deals.manage', exForbidden),
          '404': resp(
            'Proyecto no encontrado',
            errEx(404, 'NOT_FOUND', 'El proyecto de diseño no existe'),
          ),
        },
      ),
    },
    '/designs/{id}/photos/{photoId}': {
      delete: opSpec(
        'Diseño',
        'Elimina una fotografía o plano del proyecto de diseño',
        'Elimina permanentemente el archivo binario de la imagen almacenado en el proyecto de diseño.',
        true,
        [
          pathUUID(
            'id',
            'ID del proyecto de diseño',
            '11111111-1111-4111-8111-111111111111',
          ),
          pathUUID(
            'photoId',
            'ID de la imagen',
            '22222222-2222-4222-8222-222222222222',
          ),
        ],
        null,
        {
          '204': resp('Imagen eliminada', null),
          '400': resp('ID inválido', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp('Sin permiso crm.deals.manage', exForbidden),
          '404': resp(
            'Imagen no encontrada',
            errEx(404, 'NOT_FOUND', 'La imagen no existe'),
          ),
        },
      ),
    },
    '/crm/projects/{id}/payments': {
      get: opSpec('Proyectos', 'Abonos del cliente a la obra', 'Lista los abonos registrados. Requiere projects.view.', true,
        [pathUUID('id', 'ID de la obra', '55555555-5555-4555-8555-555555555555')], null,
        { '200': resp('Abonos', { items: [{ id: 'a1', amount: 5000000, method: 'Transferencia', date: '2026-11-15' }] }),
          '404': resp('Obra no encontrada o no asignada', errEx(404, 'NOT_FOUND', 'El proyecto no existe')) }),
      post: opSpec('Proyectos', 'Registra un abono', 'Requiere costing.manage.', true,
        [pathUUID('id', 'ID de la obra', '55555555-5555-4555-8555-555555555555')],
        jsonBody(objSchema({ amount: { type: 'number', example: 5000000 }, method: strProp('Método de pago', 'Transferencia'), date: strProp('Fecha AAAA-MM-DD (hoy si se omite)', '2026-11-15') }, ['amount', 'method'], { amount: 5000000, method: 'Transferencia' }), true),
        { '200': resp('Abono creado', { id: 'a1', amount: 5000000, method: 'Transferencia', date: '2026-11-15' }),
          '400': resp('Datos inválidos', exValidation), '403': resp('Sin permiso costing.manage', exForbidden) }),
    },
    '/crm/projects/{id}/payments/{paymentId}': {
      delete: opSpec('Proyectos', 'Elimina un abono', 'Requiere costing.manage.', true,
        [pathUUID('id', 'ID de la obra', '55555555-5555-4555-8555-555555555555'), pathUUID('paymentId', 'ID del abono', '66666666-6666-4666-8666-666666666666')], null,
        { '204': { description: 'Eliminado' }, '404': resp('No existe', errEx(404, 'NOT_FOUND', 'El abono no existe')) }),
    },
    '/crm/projects/{id}/team': {
      get: opSpec(
        'Proyectos',
        'Equipo asignado a la obra',
        'Personas asignadas. Sin projects.view_all solo se accede a obras donde el usuario está asignado (404 en otro caso). Requiere projects.view.',
        true,
        [pathUUID('id', 'ID de la obra', '55555555-5555-4555-8555-555555555555')],
        null,
        {
          '200': resp('Equipo de la obra', { items: [{ userId: '7aab66c7-c843-47f8-8c4e-447258fc52f8', name: 'Luis Residente', email: 'luis@acme.co', area: 'mano_de_obra' }] }),
          '404': resp('Obra no encontrada o no asignada', errEx(404, 'NOT_FOUND', 'El proyecto no existe')),
        },
      ),
      put: opSpec(
        'Proyectos',
        'Reemplaza el equipo de la obra',
        'Define exactamente quién queda asignado (ids de miembros del tenant; los demás se ignoran). Requiere projects.manage.',
        true,
        [pathUUID('id', 'ID de la obra', '55555555-5555-4555-8555-555555555555')],
        jsonBody(
          objSchema(
            { userIds: { type: 'array', items: { type: 'string', format: 'uuid' }, description: 'Usuarios asignados' } },
            ['userIds'],
            { userIds: ['7aab66c7-c843-47f8-8c4e-447258fc52f8'] },
          ),
          true,
        ),
        {
          '200': resp('Equipo actualizado', { items: [] }),
          '400': resp('Datos inválidos', exValidation),
          '403': resp('Sin permiso projects.manage', exForbidden),
          '404': resp('Obra no encontrada', errEx(404, 'NOT_FOUND', 'El proyecto no existe')),
        },
      ),
    },
    '/documents/budgets/{id}/proposal.pdf': {
      get: opSpec(
        'Documentos',
        'PDF de la propuesta comercial',
        'Genera el PDF de la propuesta con plantilla EJS. Solo precios de venta (nunca costos ni márgenes). Requiere budgets.view.',
        true,
        [pathUUID('id', 'ID del presupuesto', '33333333-3333-4333-8333-333333333333')],
        null,
        {
          '200': { description: 'Archivo PDF (application/pdf, attachment)' },
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp('Sin permiso budgets.view', exForbidden),
          '404': resp('Presupuesto no encontrado', errEx(404, 'NOT_FOUND', 'El presupuesto no existe')),
          '503': resp('Chromium no disponible', errEx(503, 'PDF_UNAVAILABLE', 'No se pudo generar el PDF. Intenta de nuevo en unos minutos.')),
        },
      ),
    },
    '/documents/account-statement.pdf': {
      post: opSpec(
        'Documentos',
        'PDF del estado de cuenta de una obra',
        'Genera el estado de cuenta. Proyecto, valor del contrato y abonos llegan en el cuerpo (el portal aún no los persiste). Requiere projects.view.',
        true,
        null,
        jsonBody(
          objSchema(
            {
              projectName: { type: 'string', example: 'Casa Los Pinos' },
              projectCode: { type: 'string', example: 'OB-0007' },
              address: { type: 'string', example: 'Cra 12 # 80-45, Bogotá' },
              clientName: { type: 'string', example: 'María Gómez' },
              contractValue: { type: 'number', description: 'Valor total del contrato', example: 42000000 },
              payments: {
                type: 'array',
                description: 'Abonos registrados (máx. 200)',
                items: {
                  type: 'object',
                  properties: {
                    date: { type: 'string', example: '2026-11-15' },
                    method: { type: 'string', example: 'Transferencia' },
                    amount: { type: 'number', example: 5000000 },
                  },
                },
              },
            },
            ['projectName', 'clientName', 'contractValue', 'payments'],
            { projectName: 'Casa Los Pinos', clientName: 'María Gómez', contractValue: 42000000, payments: [{ date: '2026-11-15', method: 'Transferencia', amount: 5000000 }] },
          ),
          true,
        ),
        {
          '200': { description: 'Archivo PDF (application/pdf, attachment)' },
          '400': resp('Cuerpo inválido', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp('Sin permiso projects.view', exForbidden),
        },
      ),
    },
    '/documents/designs/{id}/spaces/{spaceId}/sheet.pdf': {
      get: opSpec(
        'Documentos',
        'PDF de la ficha técnica de un espacio de diseño',
        'Medidas, puntos técnicos, módulos, materiales y planos del espacio (sin costos). Requiere designs.view.',
        true,
        [
          pathUUID('id', 'ID del proyecto de diseño', '11111111-1111-4111-8111-111111111111'),
          { name: 'spaceId', in: 'path', required: true, description: 'ID del espacio', schema: { type: 'string' } },
        ],
        null,
        {
          '200': { description: 'Archivo PDF (application/pdf, attachment)' },
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp('Sin permiso designs.view', exForbidden),
          '404': resp('Diseño o espacio no encontrado', errEx(404, 'NOT_FOUND', 'El espacio no existe')),
        },
      ),
    },
    '/designs/{id}/photos/{photoId}/file': {
      get: opSpec(
        'Diseño',
        'Descarga el archivo binario de una imagen de diseño',
        'Devuelve el binario JPEG, PNG o WebP con su Content-Type correspondiente.',
        true,
        [
          pathUUID(
            'id',
            'ID del proyecto de diseño',
            '11111111-1111-4111-8111-111111111111',
          ),
          pathUUID(
            'photoId',
            'ID de la imagen',
            '22222222-2222-4222-8222-222222222222',
          ),
        ],
        null,
        {
          '200': { description: 'Archivo binario de imagen (JPEG/PNG/WebP)' },
          '400': resp('ID inválido', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp('Sin permiso crm.deals.view', exForbidden),
          '404': resp(
            'Imagen no encontrada',
            errEx(404, 'NOT_FOUND', 'La imagen no existe'),
          ),
        },
      ),
    },
    '/budgets': {
      get: opSpec(
        'Presupuestos',
        'Lista los presupuestos del tenant',
        'Devuelve los presupuestos de obra (capítulos, partidas, esquema IVA/AIU y firma). sentAt, openedAt, changesRequestedAt, changeRequestedBy y changeRequestComment se omiten si no aplican; el comentario tampoco llega sin budgets.margins.view (RN-001). El código de la obra creada al aprobar usa el consecutivo P0000001 de la empresa.',
        true,
        [
          queryParam('dealId', 'Filtrar por trato CRM', {
            type: 'string',
            format: 'uuid',
          }),
          queryParam('search', 'Búsqueda por título o cliente', {
            type: 'string',
          }),
        ],
        null,
        {
          '200': resp('Lista de presupuestos', { data: [exBudget] }),
          '400': resp('Filtro inválido', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp('Sin permiso crm.quotes.view', exForbidden),
        },
      ),
      post: opSpec(
        'Presupuestos',
        'Crea un presupuesto',
        'Crea un nuevo presupuesto opcionalmente vinculado a un trato CRM (leadId).',
        true,
        null,
        jsonBody(
          objSchema(
            {
              id: strProp(
                'UUID opcional generado por cliente',
                '33333333-3333-4333-8333-333333333333',
                { format: 'uuid' },
              ),
              leadId: strProp(
                'UUID del trato CRM o referencia',
                'f7a8b9c0-1d2e-4f3a-8b4c-5d6e7f8a9b0c',
              ),
              clientName: strProp('Nombre del cliente', 'Mariana Silva'),
              title: strProp(
                'Título del presupuesto',
                'Presupuesto Cocina - Mariana Silva',
              ),
              version: { type: 'integer', example: 1 },
              status: strProp('Estado', 'draft', {
                enum: ['draft', 'sent', 'approved', 'frozen'],
              }),
              taxScheme: strProp('Esquema fiscal', 'aiu', {
                enum: ['aiu', 'iva', 'exempt'],
              }),
              adminPercentage: { type: 'number', example: 10 },
              contingencyPercentage: { type: 'number', example: 5 },
              utilityPercentage: { type: 'number', example: 5 },
              vatPercentage: { type: 'number', example: 19 },
              sellerCommissionPercentage: { type: 'number', example: 3 },
              sellerName: strProp(
                'Nombre del asesor comercial',
                'Carlos Mendoza',
              ),
              chapters: {
                type: 'array',
                description: 'Capítulos y partidas del presupuesto',
              },
              signature: {
                type: 'object',
                description: 'Firma digital del cliente (opcional)',
              },
            },
            ['clientName', 'title'],
            null,
          ),
          true,
        ),
        {
          '201': resp('Presupuesto creado', exBudget),
          '400': resp('Datos inválidos', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp('Sin permiso crm.quotes.manage', exForbidden),
          '404': resp(
            'Trato asociado no encontrado',
            errEx(404, 'NOT_FOUND', 'El trato asociado no existe'),
          ),
        },
      ),
    },
    '/budgets/{id}': {
      get: opSpec(
        'Presupuestos',
        'Obtiene un presupuesto',
        'Devuelve el presupuesto completo por ID.',
        true,
        [
          pathUUID(
            'id',
            'ID del presupuesto',
            '33333333-3333-4333-8333-333333333333',
          ),
        ],
        null,
        {
          '200': resp('Detalle del presupuesto', exBudget),
          '400': resp('ID inválido', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp('Sin permiso crm.quotes.view', exForbidden),
          '404': resp(
            'Presupuesto no encontrado',
            errEx(404, 'NOT_FOUND', 'El presupuesto no existe'),
          ),
        },
      ),
      put: opSpec(
        'Presupuestos',
        'Actualiza un presupuesto',
        'Actualiza metadatos, esquema fiscal, capítulos, partidas y firma digital.',
        true,
        [
          pathUUID(
            'id',
            'ID del presupuesto',
            '33333333-3333-4333-8333-333333333333',
          ),
        ],
        jsonBody(
          objSchema(
            {
              leadId: strProp(
                'UUID del trato CRM o referencia',
                'f7a8b9c0-1d2e-4f3a-8b4c-5d6e7f8a9b0c',
              ),
              clientName: strProp('Nombre del cliente', 'Mariana Silva'),
              title: strProp(
                'Título del presupuesto',
                'Presupuesto Cocina - Mariana Silva',
              ),
              version: { type: 'integer', example: 1 },
              status: strProp('Estado', 'draft', {
                enum: ['draft', 'sent', 'approved', 'frozen'],
              }),
              taxScheme: strProp('Esquema fiscal', 'aiu', {
                enum: ['aiu', 'iva', 'exempt'],
              }),
              adminPercentage: { type: 'number', example: 10 },
              contingencyPercentage: { type: 'number', example: 5 },
              utilityPercentage: { type: 'number', example: 5 },
              vatPercentage: { type: 'number', example: 19 },
              sellerCommissionPercentage: { type: 'number', example: 3 },
              sellerName: strProp(
                'Nombre del asesor comercial',
                'Carlos Mendoza',
              ),
              chapters: { type: 'array', description: 'Capítulos y partidas' },
              signature: { type: 'object', description: 'Firma digital' },
            },
            ['clientName', 'title'],
            null,
          ),
          true,
        ),
        {
          '200': resp('Presupuesto actualizado', exBudget),
          '400': resp('Datos o ID inválido', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp('Sin permiso crm.quotes.manage', exForbidden),
          '404': resp(
            'Presupuesto no encontrado',
            errEx(404, 'NOT_FOUND', 'El presupuesto no existe'),
          ),
        },
      ),
      delete: opSpec(
        'Presupuestos',
        'Elimina un presupuesto',
        'Elimina permanentemente el presupuesto.',
        true,
        [
          pathUUID(
            'id',
            'ID del presupuesto',
            '33333333-3333-4333-8333-333333333333',
          ),
        ],
        null,
        {
          '204': resp('Presupuesto eliminado', null),
          '400': resp('ID inválido', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp('Sin permiso crm.quotes.manage', exForbidden),
          '404': resp(
            'Presupuesto no encontrado',
            errEx(404, 'NOT_FOUND', 'El presupuesto no existe'),
          ),
        },
      ),
    },
    '/catalog': {
      get: opSpec(
        'Catálogo Maestro',
        'Lista los insumos y actividades del tenant',
        'Devuelve los insumos/ítems del catálogo maestro ordenados alfabéticamente.',
        true,
        [
          queryParam('category', 'Filtrar por categoría', {
            type: 'string',
            enum: ['material', 'labor', 'subcontract', 'equipment'],
          }),
          queryParam('search', 'Búsqueda por nombre, código o proveedor', {
            type: 'string',
          }),
        ],
        null,
        {
          '200': resp('Lista de insumos del catálogo', {
            data: [exCatalogItem],
          }),
          '400': resp('Filtro inválido', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp('Sin permiso crm.quotes.view', exForbidden),
        },
      ),
      post: opSpec(
        'Catálogo Maestro',
        'Crea un insumo o actividad en el catálogo',
        'Crea un nuevo insumo en el catálogo maestro del tenant (unitCost en centavos).',
        true,
        null,
        jsonBody(
          objSchema(
            {
              id: strProp(
                'UUID opcional generado por cliente',
                '44444444-4444-4444-8444-444444444444',
                { format: 'uuid' },
              ),
              code: strProp('Código interno opcional', 'M-01'),
              name: strProp(
                'Nombre del insumo o actividad',
                'Cemento Gris Argos Tipo UG (bulto 50kg)',
              ),
              category: strProp('Categoría', 'material', {
                enum: ['material', 'labor', 'subcontract', 'equipment'],
              }),
              unit: strProp('Unidad de medida', 'un'),
              unitCost: {
                type: 'integer',
                example: 3450000,
                description: 'Costo unitario en centavos',
              },
              suggestedSupplier: strProp(
                'Proveedor sugerido',
                'Construrama / Homecenter',
              ),
              notes: strProp(
                'Notas técnicas',
                'Cemento estructural para mampostería',
              ),
            },
            ['name', 'category', 'unit', 'unitCost'],
            null,
          ),
          true,
        ),
        {
          '201': resp('Insumo creado', exCatalogItem),
          '400': resp('Datos inválidos', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp('Sin permiso crm.quotes.manage', exForbidden),
        },
      ),
    },
    '/catalog/seed': {
      post: opSpec(
        'Catálogo Maestro',
        'Carga el catálogo base predeterminado de obra',
        'Inserta de forma idempotente los 10 insumos base estándar que falten en el tenant.',
        true,
        null,
        null,
        {
          '201': resp('Catálogo base cargado', { data: [exCatalogItem] }),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp('Sin permiso crm.quotes.manage', exForbidden),
        },
      ),
    },
    '/catalog/{id}': {
      put: opSpec(
        'Catálogo Maestro',
        'Actualiza un insumo del catálogo',
        'Actualiza los campos del insumo del catálogo maestro.',
        true,
        [
          pathUUID(
            'id',
            'ID del insumo',
            '44444444-4444-4444-8444-444444444444',
          ),
        ],
        jsonBody(
          objSchema(
            {
              code: strProp('Código interno opcional', 'M-01'),
              name: strProp(
                'Nombre del insumo o actividad',
                'Cemento Gris Argos Tipo UG (bulto 50kg)',
              ),
              category: strProp('Categoría', 'material', {
                enum: ['material', 'labor', 'subcontract', 'equipment'],
              }),
              unit: strProp('Unidad de medida', 'un'),
              unitCost: { type: 'integer', example: 3450000 },
              suggestedSupplier: strProp(
                'Proveedor sugerido',
                'Construrama / Homecenter',
              ),
              notes: strProp('Notas técnicas', 'Cemento estructural'),
            },
            ['name', 'category', 'unit', 'unitCost'],
            null,
          ),
          true,
        ),
        {
          '200': resp('Insumo actualizado', exCatalogItem),
          '400': resp('Datos o ID inválido', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp('Sin permiso crm.quotes.manage', exForbidden),
          '404': resp(
            'Insumo no encontrado',
            errEx(404, 'NOT_FOUND', 'El insumo no existe'),
          ),
        },
      ),
      delete: opSpec(
        'Catálogo Maestro',
        'Elimina un insumo del catálogo',
        'Elimina permanentemente el insumo del catálogo maestro del tenant.',
        true,
        [
          pathUUID(
            'id',
            'ID del insumo',
            '44444444-4444-4444-8444-444444444444',
          ),
        ],
        null,
        {
          '204': resp('Insumo eliminado', null),
          '400': resp('ID inválido', exValidation),
          '401': resp('Token faltante o inválido', exTokenInvalid),
          '403': resp('Sin permiso crm.quotes.manage', exForbidden),
          '404': resp(
            'Insumo no encontrado',
            errEx(404, 'NOT_FOUND', 'El insumo no existe'),
          ),
        },
      ),
    },
  };
}
