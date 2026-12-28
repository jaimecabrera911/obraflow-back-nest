// Rutas propias de Nest (sin origen Go): portal del cliente, cotización pública, plantillas, costos con
// aprobaciones, notificaciones y cierre de obra.
import {
  type M,
  errEx,
  exForbidden,
  exRateLimited,
  exTokenInvalid,
  exValidation,
  jsonBody,
  objSchema,
  opSpec,
  pathUUID,
  resp,
  strProp,
} from './openapi-helpers.js';

const ID = '11111111-1111-4111-8111-111111111111';
const AT = '2026-12-26T15:00:00Z';
const SIGNATURE = 'data:image/png;base64,iVBORw0KGgo=';

const num = (description: string, example: number, extra: M = {}): M => ({ type: 'number', description, example, ...extra });
const body = (props: M, required: string[], extra: M = {}): M =>
  jsonBody({ ...objSchema(props, required, null), ...extra }, true);
const token: M = { name: 'token', in: 'path', required: true, description: 'Token del enlace', schema: { type: 'string' } };
const uuid = (name: string, description: string): M => pathUUID(name, description, ID);
const notFound = (message: string): M => resp('No encontrado', errEx(404, 'NOT_FOUND', message));
const conflict = (code: string, message: string): M => resp(code, errEx(409, code, message));

/** Operación autenticada: añade las respuestas de validación, sesión y permiso. */
function secured(tag: string, summary: string, desc: string, params: M[], request: M | null, responses: M): M {
  return opSpec(tag, summary, desc, true, params, request, {
    ...responses,
    '400': resp('Datos inválidos', exValidation),
    '401': resp('Token faltante o inválido', exTokenInvalid),
    '403': resp('Sin permiso', exForbidden),
  });
}

/** Operación pública con límite por IP. */
function open(tag: string, summary: string, desc: string, params: M[], request: M | null, responses: M): M {
  return opSpec(tag, summary, desc, false, params, request, {
    ...responses,
    '400': resp('Datos inválidos', exValidation),
    '429': resp('Límite por IP', exRateLimited),
  });
}

const exExpense: M = {
  paymentMethod: 'Efectivo',
  receiptContentType: 'image/jpeg',
  attachments: [{ url: `/crm/projects/${ID}/expense-receipts/${ID}/file`, fileName: 'remision.pdf', contentType: 'application/pdf', size: 120000 }],
  reviewReason: null,
  reviewedByName: null,
  reviewedAt: null,
  id: ID,
  projectId: ID,
  chapterId: null,
  concept: 'Cemento',
  category: 'material',
  registeredBy: 'Carlos',
  amount: 250000,
  quantity: 1,
  unit: 'un',
  unitPrice: 250000,
  taxPercentage: 0,
  receiptUrl: `/crm/projects/${ID}/expense-receipts/${ID}/file`,
  vendor: 'Ferretería',
  date: '2026-12-26',
  createdAt: AT,
  approvalStatus: 'pending',
};

const exChangeOrder: M = {
  id: ID,
  projectId: ID,
  chapterId: null,
  title: 'Punto eléctrico adicional',
  description: 'En la cocina',
  costAmount: 100000,
  saleAmount: 150000,
  status: 'pending_signature',
  requestedBy: 'Carlos',
  createdAt: AT,
};

const exPortalView: M = {
  company: { name: 'Obras SAS' },
  client: { name: 'Mariana Silva' },
  proposal: {
    budgetId: ID,
    code: 'PRO000001',
    title: 'Cocina',
    status: 'sent',
    signedAt: null,
    signerName: null,
    changesRequestedAt: null,
    chapters: [{ name: 'Obra', items: [{ description: 'Muro', unit: 'm2', quantity: 2, unitPrice: 150, total: 300 }] }],
    subtotal: 300,
    taxLabel: 'IVA general (19%)',
    taxAmount: 57,
    total: 357,
    paymentAgreements: [{ description: 'Anticipo', percentage: 50, amount: 178.5 }],
  },
  project: { id: ID, name: 'Cocina', address: 'Calle 1', status: 'active', progressPct: 30 },
  balance: {
    contractTotal: 357,
    paidTotal: 100,
    pendingTotal: 257,
    payments: [{ date: '2026-12-20', method: 'transfer', amount: 100, reference: 'R-1' }],
  },
  changeOrders: [
    { id: ID, title: 'Adicional', description: '', saleAmount: 150, status: 'pending_signature', approvedAt: null },
  ],
  dailyLogs: [
    {
      id: ID,
      date: '2026-12-22',
      weather: 'sunny',
      notes: 'Avance',
      photos: [{ id: ID, caption: '', url: `/public/portal/{token}/photos/${ID}` }],
    },
  ],
  closeout: null,
};

const exCloseout: M = {
  closeout: {
    deliveredAt: AT,
    deliveryNotes: 'Entrega sin observaciones',
    warrantyMonths: 12,
    warrantyUntil: '2027-12-26T15:00:00Z',
    signerName: 'Mariana Silva',
    settlement: { contractTotal: 357, paidTotal: 357, pendingTotal: 0 },
  },
  checklist: { progressPercent: 100, openTimeEntries: 0, pendingChangeOrders: 0, pendingExpenses: 0, pendingBalance: 0 },
};

const expenseProps: M = {
  chapterId: strProp('Capítulo de costos', ID, { nullable: true }),
  budgetItemId: strProp('Partida del presupuesto', 'item-1', { nullable: true }),
  concept: strProp('Concepto', 'Cemento'),
  category: strProp('Categoría', 'material', { enum: ['material', 'labor', 'equipment', 'subcontract'] }),
  amount: num('Monto', 250000),
  receiptUrl: strProp('Comprobante principal subido a la obra, imagen o PDF (RN-003)', exExpense.receiptUrl as string),
  paymentMethod: strProp('Nombre de un medio de pago activo. PUT: omitido conserva, vacío o null borra', 'Efectivo', { nullable: true }),
  attachmentUrls: {
    type: 'array',
    maxItems: 9,
    items: { type: 'string' },
    description: 'Adjuntos adicionales subidos con expense-receipts. PUT: omitido conserva, [] borra. Sin costing.manage solo archivos propios.',
    example: [],
  },
  vendor: strProp('Proveedor', 'Ferretería'),
  date: strProp('Fecha', '2026-12-26', { format: 'date' }),
  clientRequestId: strProp('Idempotencia: repetir el POST devuelve el gasto ya creado', ID, {
    format: 'uuid',
    nullable: true,
  }),
};

const signatureProps: M = {
  signerName: strProp('Nombre de quien firma (2 a 150)', 'Mariana Silva'),
  signerIdNumber: strProp('Documento (3 a 30)', '1020304050'),
};

function portalPaths(): M {
  const tag = 'Portal del cliente';
  const signBody = body(
    { ...signatureProps, signaturePng: strProp('Data URI, máximo 500000', SIGNATURE), termsAccepted: { type: 'boolean', enum: [true] } },
    ['signerName', 'signerIdNumber', 'signaturePng', 'termsAccepted'],
    { additionalProperties: false },
  );
  const feedbackBody = body(
    { name: strProp('Nombre (2 a 150)', 'Mariana'), comment: strProp('Comentario (3 a 2000)', 'Cambiar el enchape') },
    ['name', 'comment'],
    { additionalProperties: false },
  );
  const view = resp('Vista del portal (solo precios de venta)', exPortalView);
  const missing = notFound('El enlace no existe o ya no está disponible');
  const linked = resp('Enlace creado (revoca el anterior)', { token: 'token-opaco', expiresAt: AT });

  return {
    '/budgets/{id}/portal-link': {
      post: secured(
        tag,
        'Crea el enlace de una propuesta',
        'budgets.manage y budgets.margins.view. Marca el presupuesto como enviado; si había cambios solicitados, sube la versión y limpia la solicitud. El enlace muestra el saldo (cuando ya hay obra) si quien lo crea tiene payments.view.',
        [uuid('id', 'ID del presupuesto')],
        null,
        { '201': linked, '404': notFound('El presupuesto no existe') },
      ),
      delete: secured(tag, 'Revoca el enlace de una propuesta', 'budgets.manage y budgets.margins.view.', [uuid('id', 'ID del presupuesto')], null, {
        '204': resp('Revocado', null),
      }),
    },
    '/crm/projects/{id}/portal-link': {
      post: secured(tag, 'Crea el enlace de una obra', 'projects.manage y payments.view.', [uuid('id', 'ID del proyecto')], null, {
        '201': linked,
        '404': notFound('El proyecto no existe'),
      }),
      delete: secured(tag, 'Revoca el enlace de una obra', 'projects.manage y payments.view.', [uuid('id', 'ID del proyecto')], null, {
        '204': resp('Revocado', null),
      }),
    },
    '/public/portal/{token}': {
      get: open(tag, 'Vista del cliente', 'La primera apertura de una propuesta avisa al equipo. 60/min por IP.', [token], null, {
        '200': view,
        '404': missing,
      }),
    },
    '/public/portal/{token}/photos/{photoId}': {
      get: open(tag, 'Foto de bitácora visible', '600/min por IP.', [token, uuid('photoId', 'ID de la foto')], null, {
        '200': { description: 'Imagen', content: { 'image/jpeg': {} } },
        '404': missing,
      }),
    },
    '/public/portal/{token}/sign-proposal': {
      post: open(tag, 'Firma la propuesta', '10 firmas cada 10 min por IP.', [token], signBody, {
        '200': view,
        '404': missing,
        '409': conflict('ALREADY_SIGNED', 'La propuesta ya fue firmada'),
      }),
    },
    '/public/portal/{token}/request-changes': {
      post: open(
        tag,
        'Pide cambios a la propuesta sin firmar',
        'Una segunda solicitud reemplaza la primera. 10 cada 10 min por IP (compartido con el rechazo).',
        [token],
        feedbackBody,
        { '200': view, '404': missing, '409': conflict('ALREADY_SIGNED', 'La propuesta ya fue firmada') },
      ),
    },
    '/public/portal/{token}/change-orders/{changeOrderId}/sign': {
      post: open(tag, 'Firma una orden de cambio', '10 firmas cada 10 min por IP.', [token, uuid('changeOrderId', 'ID de la orden')], signBody, {
        '200': view,
        '404': missing,
        '409': conflict('CHANGE_ORDER_NOT_PENDING', 'La orden de cambio ya fue aprobada o rechazada'),
      }),
    },
    '/public/portal/{token}/change-orders/{changeOrderId}/reject': {
      post: open(
        tag,
        'Rechaza una orden de cambio',
        '10 cada 10 min por IP (compartido con la solicitud de cambios).',
        [token, uuid('changeOrderId', 'ID de la orden')],
        feedbackBody,
        {
          '200': view,
          '404': missing,
          '409': conflict('CHANGE_ORDER_NOT_PENDING', 'La orden de cambio ya fue aprobada o rechazada'),
        },
      ),
    },
  };
}

function quoteAndTemplatePaths(): M {
  const branch: M = { name: 'branchCode', in: 'path', required: true, description: 'Código o ID de la sucursal', schema: { type: 'string' } };
  const missing = notFound('El enlace no existe o ya no está disponible');
  const quoteBody = body(
    {
      name: strProp('Nombre', 'Ana Pérez'),
      phone: strProp('Teléfono (mínimo 7 dígitos)', '3001234567'),
      email: strProp('Correo', 'ana@acme.com', { nullable: true }),
      address: strProp('Dirección', 'Calle 1', { nullable: true }),
      departmentId: strProp('Departamento', ID, { nullable: true }),
      cityId: strProp('Ciudad', ID, { nullable: true }),
      projectType: strProp('Tipo de proyecto', 'Cocina'),
      estimatedBudget: num('En pesos', 10000000, { nullable: true }),
      notes: strProp('Notas', 'Remodelación', { nullable: true }),
      website: strProp('Campo trampa: enviar vacío', ''),
    },
    ['name', 'phone', 'projectType'],
    { additionalProperties: false },
  );
  const percentages: M = {
    adminPercentage: 10,
    contingencyPercentage: 5,
    utilityPercentage: 5,
    vatPercentage: 19,
    sellerCommissionPercentage: 0,
  };
  const template: M = {
    id: ID,
    name: 'Cocina básica',
    description: '',
    projectType: 'Cocina',
    taxScheme: 'aiu',
    percentages,
    chapters: [],
    createdAt: AT,
  };
  const templateBody = body(
    {
      id: strProp('Solo POST: id del cliente (idempotente)', ID, { format: 'uuid' }),
      name: strProp('Nombre (2 a 150)', 'Cocina básica'),
      description: strProp('Descripción', ''),
      projectType: strProp('Tipo de proyecto', 'Cocina'),
      taxScheme: strProp('Esquema', 'aiu', { enum: ['aiu', 'iva', 'exempt'] }),
      percentages: { type: 'object', example: percentages },
      chapters: { type: 'array', items: { type: 'object' } },
    },
    ['name', 'projectType', 'taxScheme', 'percentages', 'chapters'],
    { additionalProperties: false },
  );
  const tag = 'Plantillas de presupuesto';
  const byId = [uuid('id', 'ID de la plantilla')];
  const manage = 'budgets.manage y budgets.margins.view.';

  return {
    '/public/quote/{branchCode}': {
      get: open('Cotización pública', 'Datos de la sucursal', '60/min por IP.', [branch], null, {
        '200': resp('Sucursal', { companyName: 'Obras SAS', branchName: 'Casa Matriz' }),
        '404': missing,
      }),
      post: open('Cotización pública', 'Envía una solicitud', 'Crea cliente y trato con origen web. 5 cada 10 min por IP.', [branch], quoteBody, {
        '201': resp('Recibida', { received: true }),
        '404': missing,
      }),
    },
    '/budget-templates': {
      get: secured(tag, 'Lista las plantillas', 'budgets.view y budgets.margins.view.', [], null, {
        '200': resp('Plantillas', { data: [template] }),
      }),
      post: secured(tag, 'Crea una plantilla', manage, [], templateBody, {
        '201': resp('Creada', template),
        '409': conflict('CONFLICT', 'El ID de la plantilla no está disponible'),
      }),
    },
    '/budget-templates/{id}': {
      put: secured(tag, 'Actualiza una plantilla', manage, byId, templateBody, {
        '200': resp('Actualizada', template),
        '404': notFound('La plantilla no existe'),
      }),
      delete: secured(tag, 'Elimina una plantilla', manage, byId, null, {
        '204': resp('Eliminada', null),
        '404': notFound('La plantilla no existe'),
      }),
    },
  };
}

function costingPaths(): M {
  const tag = 'Costos';
  const project = uuid('id', 'ID del proyecto');
  const expense = [project, uuid('expenseId', 'ID del gasto')];
  const order = [project, uuid('changeOrderId', 'ID de la orden')];
  const redaction = ' Sin budgets.margins.view los importes van en 0 y se omite rejectionComment (RN-001).';
  const required = ['concept', 'category', 'amount', 'receiptUrl'];
  const orderNotFound = notFound('Orden de cambio no encontrada');
  const notPending = conflict('CHANGE_ORDER_NOT_PENDING', 'La orden de cambio ya fue aprobada o rechazada');
  const review = (summary: string, status: string, required: string[]): M =>
    secured(
      tag,
      summary,
      'costing.manage. Desde cualquier estado. reason obligatorio al rechazar. Obra liquidada: 409 PROJECT_CLOSED. Avisa a quien registró el gasto.',
      expense,
      body({ reason: strProp('Motivo (máximo 1000)', 'Falta el detalle en la factura') }, required),
      {
        '200': resp('Gasto revisado', {
          ...exExpense,
          approvalStatus: status,
          reviewReason: 'Falta el detalle en la factura',
          reviewedByName: 'Ana',
          reviewedAt: AT,
        }),
        '404': notFound('Gasto no encontrado'),
        '409': conflict('PROJECT_CLOSED', 'La obra está en estado "Liquidado"; no admite gastos.'),
      },
    );
  const comment = { body: strProp('HTML del comentario', '<p>Revisa la factura</p>') };
  const exComment = { id: ID, authorId: ID, authorName: 'Ana', body: '<p>Revisa la factura</p>', createdAt: AT, updatedAt: AT, edited: false };
  const commentAccess = 'costing.view y acceso a la obra. Sin costing.manage solo en gastos propios (si no, 404).';

  return {
    '/crm/projects/{id}/costing': {
      get: secured(
        tag,
        'Costos de la obra',
        'costing.view. Gastos pending o rejected no cuentan en actualSpent ni totalSpent; los pending suman en summary.pendingSpent.' + redaction,
        [project],
        null,
        {
          '200': resp('Costos', {
            projectId: ID,
            chapters: [],
            expenses: [exExpense],
            changeOrders: [{ ...exChangeOrder, status: 'rejected', rejectionComment: 'No lo necesito' }],
            summary: { totalBudget: 1000000, totalSpent: 0, pendingSpent: 250000, remaining: 1000000, utilizationPct: 0 },
          }),
        },
      ),
    },
    '/crm/projects/{id}/expenses': {
      post: secured(
        tag,
        'Registra un gasto',
        'costing.view. Con presupuesto aprobado, lo que excede queda approvalStatus pending.',
        [project],
        body(expenseProps, required),
        {
          '201': resp('Gasto creado', exExpense),
          '409': conflict('CLIENT_REQUEST_ID_CONFLICT', 'El identificador de la solicitud ya se usó en otra obra'),
        },
      ),
    },
    '/crm/projects/{id}/expenses/{expenseId}': {
      put: secured(
        tag,
        'Edita un gasto',
        'costing.manage edita cualquiera. Con solo costing.view, el propio en pending o rejected, y queda pending. Editar un rechazado siempre lo deja pending.',
        expense,
        body(expenseProps, required),
        {
          '200': resp('Gasto actualizado', exExpense),
          '404': notFound('Gasto no encontrado'),
          '409': conflict('EXPENSE_NOT_EDITABLE', 'El gasto ya fue aprobado y no puedes modificarlo'),
        },
      ),
    },
    '/crm/projects/{id}/expenses/{expenseId}/approve': { post: review('Aprueba un gasto', 'approved', []) },
    '/crm/projects/{id}/expenses/{expenseId}/reject': { post: review('Rechaza un gasto', 'rejected', ['reason']) },
    '/crm/projects/{projectId}/expenses/{expenseId}/comments': {
      get: secured(tag, 'Comentarios de un gasto', commentAccess, [uuid('projectId', 'ID del proyecto'), expense[1]], null, {
        '200': resp('Comentarios', { items: [exComment] }),
        '404': notFound('El gasto no existe'),
      }),
      post: secured(tag, 'Comenta un gasto', commentAccess + ' Editar y eliminar: PATCH/DELETE /comments/{id} (solo el autor).', [uuid('projectId', 'ID del proyecto'), expense[1]], body(comment, ['body']), {
        '201': resp('Comentario creado', exComment),
        '404': notFound('El gasto no existe'),
      }),
    },
    '/crm/projects/{id}/change-orders/request': {
      post: secured(
        tag,
        'Solicita una orden de cambio',
        'costing.view y acceso a la obra. Nace en draft, sin importes; no aparece en el portal.',
        [project],
        body({ title: strProp('Título (1 a 200)', 'Punto eléctrico'), description: strProp('Descripción (máximo 2000)', '') }, ['title']),
        { '201': resp('Borrador creado', { ...exChangeOrder, status: 'draft', costAmount: 0, saleAmount: 0 }) },
      ),
    },
    '/crm/projects/{id}/change-orders/{changeOrderId}/quote': {
      put: secured(
        tag,
        'Cotiza una orden de cambio',
        'costing.manage. Solo draft o pending_signature; queda pending_signature. Omitir chapterId conserva el actual.' + redaction,
        order,
        body(
          {
            costAmount: num('Costo estimado', 100000, { minimum: 0 }),
            saleAmount: num('Valor de venta, mayor que cero', 150000),
            chapterId: strProp('Capítulo', ID, { nullable: true }),
          },
          ['costAmount', 'saleAmount'],
        ),
        { '200': resp('Orden cotizada', exChangeOrder), '404': orderNotFound, '409': notPending },
      ),
    },
    '/crm/projects/{id}/change-orders/{changeOrderId}/approve': {
      post: secured(
        tag,
        'Aprueba con la firma del cliente',
        'costing.manage. Solo pending_signature. Sin firma completa responde SIGNATURE_REQUIRED (RN-002).' + redaction,
        order,
        body({ ...signatureProps, clientSignature: strProp('Data URI, máximo 500000', SIGNATURE) }, [
          'signerName',
          'signerIdNumber',
          'clientSignature',
        ]),
        { '200': resp('Orden aprobada', { ...exChangeOrder, status: 'approved' }), '404': orderNotFound, '409': notPending },
      ),
    },
    '/crm/projects/{id}/change-orders/{changeOrderId}/reject': {
      post: secured(tag, 'Rechaza una orden', 'costing.manage. Desde draft o pending_signature.' + redaction, order, null, {
        '200': resp('Orden rechazada', { ...exChangeOrder, status: 'rejected' }),
        '404': orderNotFound,
        '409': notPending,
      }),
    },
  };
}

function treasuryPaths(): M {
  const tag = 'Tesorería';
  const id = (name: string, label: string) => uuid(name, label);
  const method = { id: ID, name: 'Transferencia', requiresBank: true, isActive: true, sortOrder: 1 };
  const account = {
    id: ID,
    bankId: ID,
    bankName: 'Bancolombia',
    accountType: 'savings',
    accountNumber: '123-456',
    isActive: true,
    supplierId: null,
    createdAt: AT,
    updatedAt: AT,
  };
  const methodProps = {
    name: strProp('Nombre (1 a 60)', 'Transferencia'),
    requiresBank: { type: 'boolean', example: true },
    isActive: { type: 'boolean', example: true },
    sortOrder: num('Orden', 1),
  };
  const accountProps = {
    bankId: strProp('Banco del catálogo', ID),
    accountType: strProp('Tipo', 'savings', { enum: ['savings', 'checking'] }),
    accountNumber: strProp('Dígitos, espacios y guiones (máximo 40)', '123-456'),
    isActive: { type: 'boolean', example: true },
  };
  const crud = (base: string, owner: M[], access: string): M => ({
    [base]: {
      get: secured(tag, 'Lista cuentas', access, owner, null, { '200': resp('Cuentas', { data: [account] }) }),
      post: secured(tag, 'Crea una cuenta', access, owner, body(accountProps, ['bankId', 'accountType', 'accountNumber']), {
        '201': resp('Cuenta creada', account),
        '409': conflict('CONFLICT', 'Esa cuenta ya está registrada en ese banco'),
      }),
    },
    [`${base}/{accountId}`]: {
      patch: secured(tag, 'Edita o desactiva una cuenta', access, [...owner, id('accountId', 'ID de la cuenta')], body(accountProps, []), {
        '200': resp('Cuenta actualizada', account),
        '404': notFound('La cuenta no existe'),
      }),
      delete: secured(tag, 'Elimina una cuenta sin uso', access, [...owner, id('accountId', 'ID de la cuenta')], null, {
        '204': resp('Eliminada', null),
        '409': conflict('CONFLICT', 'La cuenta tiene abonos asociados; desactívela en lugar de eliminarla'),
      }),
    },
  });
  const supplierCrud = crud('/suppliers/{id}/bank-accounts', [id('id', 'ID del proveedor')], 'suppliers.manage.');
  const companyCrud = crud('/bank-accounts', [], 'treasury.manage; la lectura también con payments.view.');
  return {
    '/payment-methods': {
      get: secured(
        tag,
        'Medios de pago',
        'payments.view, payments.manage, costing.view, suppliers.manage o treasury.manage. Sin treasury.manage solo los activos.',
        [],
        null,
        { '200': resp('Medios', { data: [method] }) },
      ),
      post: secured(tag, 'Crea un medio de pago', 'treasury.manage.', [], body(methodProps, ['name']), {
        '201': resp('Medio creado', method),
        '409': conflict('CONFLICT', 'Ya existe un medio de pago con ese nombre'),
      }),
    },
    '/payment-methods/{id}': {
      patch: secured(tag, 'Edita o desactiva un medio', 'treasury.manage.', [id('id', 'ID del medio')], body(methodProps, []), {
        '200': resp('Medio actualizado', method),
        '404': notFound('El medio de pago no existe'),
      }),
      delete: secured(tag, 'Elimina un medio sin uso', 'treasury.manage.', [id('id', 'ID del medio')], null, {
        '204': resp('Eliminado', null),
        '409': conflict('CONFLICT', 'El medio de pago ya se usó; desactívelo en lugar de eliminarlo'),
      }),
    },
    ...companyCrud,
    ...supplierCrud,
  };
}

function inboxAndCloseoutPaths(): M {
  const project = [uuid('id', 'ID del proyecto')];
  const tag = 'Notificaciones';
  return {
    '/notifications': {
      get: secured(
        tag,
        'Mis notificaciones',
        'Las 100 más recientes; unread cuenta todas. Las reciben los miembros con budgets.margins.view. Tipos: proposal_opened, proposal_signed, proposal_changes_requested, change_order_signed, change_order_rejected, change_order_requested, expense_pending, project_assigned (a cada persona recién agregada al equipo), expense_approved, expense_rejected (a quien registró el gasto), expense_comment (a quien lo registró o, si comenta esa persona, a los revisores). Los tres últimos usan entityType expense, entityId = gasto y projectId.',
        [],
        null,
        {
          '200': resp('Bandeja', {
            items: [
              {
                id: ID,
                type: 'expense_pending',
                title: 'Gasto por aprobar',
                body: 'Un gasto de la obra Cocina supera el presupuesto y espera aprobación.',
                entityType: 'project',
                entityId: ID,
                createdAt: AT,
                readAt: null,
              },
            ],
            unread: 1,
          }),
        },
      ),
    },
    '/notifications/{id}/read': {
      post: secured(tag, 'Marca una como leída', 'Solo las propias.', [uuid('id', 'ID de la notificación')], null, {
        '204': resp('Leída', null),
        '404': notFound('Notificación no encontrada'),
      }),
    },
    '/notifications/read-all': {
      post: secured(tag, 'Marca todas como leídas', 'Solo las propias.', [], null, { '204': resp('Leídas', null) }),
    },
    '/crm/projects/{id}/closeout': {
      get: secured('Cierre de obra', 'Acta de entrega', 'projects.view. Sin cierre: closeout = null. Sin márgenes la liquidación va en 0 y checklist.pendingBalance en null. checklist.progressPercent es null si el cronograma no tiene tareas.', project, null, {
        '200': resp('Cierre', exCloseout),
        '404': notFound('Proyecto no encontrado'),
      }),
      post: secured(
        'Cierre de obra',
        'Entrega y cierra la obra',
        'projects.manage. Exige estado review (si no, INVALID_TRANSITION). La obra queda completed. Responde 409 CLOSEOUT_PENDING (avance menor a 100, turnos sin salida, órdenes draft o pending_signature, o gastos pending; el mensaje nombra cada bloqueo; el saldo no bloquea) o ALREADY_CLOSED.',
        project,
        body(
          {
            deliveryNotes: strProp('Texto o HTML del editor (máximo 10000)', 'Entrega sin observaciones'),
            warrantyMonths: { type: 'integer', minimum: 0, maximum: 120, example: 12 },
            ...signatureProps,
            clientSignature: strProp('Data URI, máximo 500000', SIGNATURE),
          },
          ['warrantyMonths', 'signerName', 'signerIdNumber', 'clientSignature'],
        ),
        {
          '201': resp('Obra cerrada', exCloseout),
          '404': notFound('Proyecto no encontrado'),
          '409': resp('No se puede cerrar', errEx(409, 'CLOSEOUT_PENDING', 'Hay órdenes de cambio o gastos pendientes por resolver')),
        },
      ),
    },
  };
}

function lifecyclePaths(): M {
  const project = [uuid('id', 'ID del proyecto')];
  const statuses = ['study', 'approved', 'planning', 'active', 'paused', 'review', 'completed', 'liquidated', 'cancelled'];
  const tag = 'Ciclo de vida de obra';
  return {
    '/crm/projects/{id}/status': {
      post: secured(
        tag,
        'Cambia el estado de la obra',
        'projects.manage. Transiciones: study→approved|cancelled; approved→planning|cancelled; planning→active|cancelled; active→paused|review|cancelled; paused→active|cancelled; review→active|cancelled (completed solo con el acta de entrega); completed→liquidated (sin pendientes ni saldo). PATCH de la obra ya no cambia el estado (409 STATUS_CHANGE_NOT_ALLOWED).',
        project,
        body(
          { status: strProp('Estado destino', 'planning', { enum: statuses }), note: strProp('Hito o documento (1 a 1000)', 'Contrato 012') },
          ['status', 'note'],
        ),
        {
          '200': resp('Obra actualizada', { id: ID, status: 'planning' }),
          '404': notFound('El proyecto no existe'),
          '409': resp(
            'INVALID_TRANSITION, CLOSEOUT_REQUIRED o LIQUIDATION_PENDING',
            errEx(409, 'INVALID_TRANSITION', 'No se puede pasar de "En estudio / Licitación" a "En ejecución".'),
          ),
        },
      ),
    },
    '/crm/projects/{id}/status-history': {
      get: secured(tag, 'Historial de estados', 'projects.view. Más reciente primero.', project, null, {
        '200': resp('Historial', {
          items: [{ id: ID, from: 'approved', to: 'planning', note: 'Contrato 012', userId: ID, userName: 'Ana', createdAt: AT }],
        }),
        '404': notFound('El proyecto no existe'),
      }),
    },
  };
}

export function extensionPaths(): M {
  return { ...portalPaths(), ...quoteAndTemplatePaths(), ...costingPaths(), ...treasuryPaths(), ...inboxAndCloseoutPaths(), ...lifecyclePaths() };
}
