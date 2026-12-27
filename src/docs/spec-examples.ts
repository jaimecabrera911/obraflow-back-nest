// Generado mecánicamente desde internal/docs (Go). Mantener sincronizado con el origen.
import { type M } from './openapi-helpers.js';

export const exSession: M = {
  accessToken: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiI…',
  refreshToken: 'mS2pXc7rT9wYbN4hL6jF0dGaE5uI1sVqA8o',
  expiresIn: 900,
  activeTenant: {
    id: '9b2e7d4a-1c3b-4a5f-8d9e-0a1b2c3d4e5f',
    name: 'ACME Construcciones',
    role: 'owner',
    permissions: ['tenant.view', 'members.view', 'roles.view'],
  },
  memberships: [
    {
      tenantId: '9b2e7d4a-1c3b-4a5f-8d9e-0a1b2c3d4e5f',
      tenantName: 'ACME Construcciones',
      roleId: '6a4b2c1d-3e5f-4a7b-8c9d-0e1f2a3b4c5d',
      roleName: 'owner',
    },
  ],
};

export const exTenant: M = {
  id: '6a4b2c1d-3e5f-4a7b-8c9d-0e1f2a3b4c5d',
  name: 'ACME Construcciones',
  status: 'active',
  createdAt: '2026-11-22T21:34:25.000Z',
  role: 'owner',
};

export const exBranch: M = {
  id: 'b3f6a27e-8c31-4d1a-96e5-79a83d735012',
  tenantId: '6a4b2c1d-3e5f-4a7b-8c9d-0e1f2a3b4c5d',
  name: 'Casa Matriz',
  code: 'MATRIZ',
  isDefault: true,
  status: 'active',
  address: 'Av. Principal # 100',
  city: 'Bogotá',
  phone: '+57 300 1234567',
  email: 'matriz@constructora.com',
  createdAt: '2026-11-23T10:00:00.000Z',
  updatedAt: '2026-11-23T10:00:00.000Z',
};

export const exContact: M = {
  id: 'e5f6a7b8-9c0d-4e1f-a2b3-c4d5e6f7a8b9',
  clientId: 'a1d2c3b4-5e6f-4a7b-8c9d-0e1f2a3b4c5d',
  name: 'Carlos Mendoza',
  jobTitle: 'Director de Proyectos',
  email: 'cmendoza@altavista.com',
  phone: '+57 310 9876543',
  isPrimary: true,
  createdAt: '2026-11-23T10:00:00.000Z',
  updatedAt: '2026-11-23T10:00:00.000Z',
};

export const exClient: M = {
  id: 'a1d2c3b4-5e6f-4a7b-8c9d-0e1f2a3b4c5d',
  branchId: 'b3f6a27e-8c31-4d1a-96e5-79a83d735012',
  branch: {
    id: 'b3f6a27e-8c31-4d1a-96e5-79a83d735012',
    name: 'Casa Matriz',
    code: 'MATRIZ',
  },
  name: 'Inversiones e Inmobiliaria Altavista S.A.',
  taxId: '901.234.567-8',
  email: 'contacto@altavista.com',
  phone: '+57 300 1234567',
  address: 'Calle 100 # 15-20',
  city: 'Bogotá',
  notes: 'Cliente corporativo de edificaciones comerciales',
  status: 'active',
  dealsCount: 0,
  contacts: [exContact],
  createdAt: '2026-11-23T10:00:00.000Z',
  updatedAt: '2026-11-23T10:00:00.000Z',
};

export const exDeal: M = {
  // origin solo aparece en tratos web; proposalStatus es null sin propuesta.
  origin: 'web',
  proposalStatus: null,
  id: 'f7a8b9c0-1d2e-4f3a-8b4c-5d6e7f8a9b0c',
  clientId: 'a1d2c3b4-5e6f-4a7b-8c9d-0e1f2a3b4c5d',
  client: {
    id: 'a1d2c3b4-5e6f-4a7b-8c9d-0e1f2a3b4c5d',
    name: 'Inversiones e Inmobiliaria Altavista S.A.',
  },
  branchId: 'b3f6a27e-8c31-4d1a-96e5-79a83d735012',
  branch: {
    id: 'b3f6a27e-8c31-4d1a-96e5-79a83d735012',
    name: 'Casa Matriz',
    code: 'MATRIZ',
  },
  title: 'Construcción Edificio Mirador',
  projectId: null,
  stage: 'prospecting',
  currency: 'COP',
  estimatedValue: 250000000,
  expectedCloseDate: '2026-12-31T00:00:00.000Z',
  assignedUserId: null,
  lostReason: null,
  notes: 'Cliente solicita cotización llave en mano.',
  visitDate: '2026-11-25',
  visitPhotosCount: 1,
  coverSurveyPhotoId: '8f1e2d3c-4b5a-6978-9012-abcdef123456',
  createdAt: '2026-11-23T10:00:00.000Z',
  updatedAt: '2026-11-23T10:00:00.000Z',
};

export const exSurveyPhoto: M = {
  id: '8f1e2d3c-4b5a-6978-9012-abcdef123456',
  dealId: 'f7a8b9c0-1d2e-4f3a-8b4c-5d6e7f8a9b0c',
  area: 'Cocina',
  caption: 'Estado actual - Cocina',
  contentType: 'image/jpeg',
  fileSize: 124500,
  createdAt: '2026-11-25T14:20:00.000Z',
};

export const exSurvey: M = {
  dealId: 'f7a8b9c0-1d2e-4f3a-8b4c-5d6e7f8a9b0c',
  visitDate: '2026-11-25',
  notes: '<p>Medidas iniciales de cocina 4.20m x 3.10m.</p>',
  photos: [exSurveyPhoto],
  updatedAt: '2026-11-25T14:25:00.000Z',
};

export const exDesignProject: M = {
  id: '11111111-1111-4111-8111-111111111111',
  leadId: 'f7a8b9c0-1d2e-4f3a-8b4c-5d6e7f8a9b0c',
  dealId: 'f7a8b9c0-1d2e-4f3a-8b4c-5d6e7f8a9b0c',
  projectName: 'Diseño Cocina - Mariana Silva',
  clientName: 'Mariana Silva',
  clientPhone: '+57 310 456 7890',
  clientAddress: 'Calle 127 # 15-40',
  activeVersionId: 'ver_01_v1',
  versions: [],
  createdAt: '2026-11-25T15:00:00.000Z',
  updatedAt: '2026-11-25T15:00:00.000Z',
};

export const exBudget: M = {
  id: '33333333-3333-4333-8333-333333333333',
  leadId: 'f7a8b9c0-1d2e-4f3a-8b4c-5d6e7f8a9b0c',
  dealId: 'f7a8b9c0-1d2e-4f3a-8b4c-5d6e7f8a9b0c',
  clientName: 'Mariana Silva',
  title: 'Presupuesto Cocina - Mariana Silva',
  version: 1,
  status: 'draft',
  taxScheme: 'aiu',
  adminPercentage: 10,
  contingencyPercentage: 5,
  utilityPercentage: 5,
  vatPercentage: 19,
  sellerCommissionPercentage: 3,
  sellerName: 'Carlos Mendoza',
  chapters: [],
  // Se omiten cuando no aplican.
  sentAt: '2026-12-09T15:00:00.000Z',
  openedAt: '2026-12-10T15:00:00.000Z',
  changesRequestedAt: '2026-12-11T15:00:00.000Z',
  changeRequestedBy: 'Mariana',
  changeRequestComment: 'Cambiar el enchape',
  createdAt: '2026-12-08T15:00:00.000Z',
  updatedAt: '2026-12-08T15:00:00.000Z',
};

export const exCatalogItem: M = {
  id: '44444444-4444-4444-8444-444444444444',
  code: 'M-01',
  name: 'Cemento Gris Argos Tipo UG (bulto 50kg)',
  category: 'material',
  unit: 'un',
  unitCost: 3450000,
  suggestedSupplier: 'Construrama / Homecenter',
  notes: 'Cemento estructural para mampostería',
  createdAt: '2026-12-08T15:00:00.000Z',
  updatedAt: '2026-12-08T15:00:00.000Z',
};

export const exQuote: M = {
  id: '3c9d8e7f-6a5b-4c3d-9e2f-1a0b9c8d7e6f',
  dealId: 'f7a8b9c0-1d2e-4f3a-8b4c-5d6e7f8a9b0c',
  code: 'COT-2026-001',
  status: 'draft',
  currency: 'COP',
  taxRate: 1900,
  subtotal: 1230000,
  taxAmount: 233700,
  total: 1463700,
  validUntil: '2026-12-15T00:00:00.000Z',
  notes: 'Validez de la oferta 30 días calendario.',
  items: [
    {
      id: 'd1e2f3a4-b5c6-4d7e-8f9a-0b1c2d3e4f5a',
      position: 1,
      category: '01 Obras preliminares',
      description: 'Cerramiento perimetral de obra en lámina h=2.00m',
      unit: 'ml',
      quantity: 12000,
      unitPrice: 3500,
      totalPrice: 420000,
    },
  ],
  createdAt: '2026-11-24T10:00:00.000Z',
  updatedAt: '2026-11-24T10:00:00.000Z',
};

export const exActivity: M = {
  id: '9b8a7c6d-5e4f-4a3b-9c2d-1e0f9a8b7c6d',
  clientId: 'a1d2c3b4-5e6f-4a7b-8c9d-0e1f2a3b4c5d',
  dealId: 'f7a8b9c0-1d2e-4f3a-8b4c-5d6e7f8a9b0c',
  userId: 'c4d5e6f7-a8b9-4c0d-8e1f-2a3b4c5d6e7f',
  type: 'site_visit',
  title: 'Inspección técnica de suelo y accesos',
  description:
    'Reunión en terreno con el ingeniero de suelos del cliente para revisar cotas.',
  scheduledAt: '2026-12-05T14:00:00.000Z',
  completedAt: null,
  resultNotes: null,
  createdAt: '2026-11-24T10:00:00.000Z',
  updatedAt: '2026-11-24T10:00:00.000Z',
};

export const exProject: M = {
  id: 'd1e2f3a4-b5c6-4d7e-8f90-1a2b3c4d5e6f',
  branchId: 'b3f6a27e-8c31-4d1a-96e5-79a83d735012',
  clientId: 'a1d2c3b4-5e6f-4a7b-8c9d-0e1f2a3b4c5d',
  dealId: 'f7a8b9c0-1d2e-4f3a-8b4c-5d6e7f8a9b0c',
  code: 'OBRA-2026-001',
  name: 'Edificio Residencial Altavista',
  status: 'planning',
  currency: 'COP',
  initialBudget: 245000000,
  contractValue: 0,
  hasContract: false,
  budgetItemsCount: 18,
  startDate: '2027-01-15T00:00:00.000Z',
  estimatedEndDate: '2027-12-20T00:00:00.000Z',
  createdAt: '2026-11-23T11:00:00.000Z',
};
