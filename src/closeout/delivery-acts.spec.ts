import { describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '../config/config.js';
import { buildDeliveryActView } from '../documents/builders/delivery-act.builder.js';
import type { CompanyIdentity, DeliveryActRow } from '../documents/documents.types.js';
import { TemplateEngineService } from '../documents/template-engine.service.js';
import { detectActFileMime, DOCX_MIME, exceedsActImageLimit } from './delivery-acts.files.js';
import { DraftBody, EmitBody } from './delivery-acts.schemas.js';
import { DeliveryActsService } from './delivery-acts.service.js';

const USER = '11111111-1111-4111-8111-111111111111';
const PROJECT = '22222222-2222-4222-8222-222222222222';
const SIGNATURE = 'data:image/png;base64,iVBORw0KGgo=';
const complete = {
  type: 'partial' as const,
  deliveryDate: '2026-12-20',
  warrantyMonths: 12,
  deliveredByUserId: USER,
  receiverName: 'Ana Ruiz',
  receiverIdNumber: 'CC 123',
  receiverRole: '',
  items: [{ label: 'Pintura', status: 'ok' as const }],
  observations: '',
  remediationDate: null,
  attachments: [] as string[],
  contractorSignature: SIGNATURE,
  clientSignature: SIGNATURE,
  accepted: true as const,
};
const paths = (body: unknown) => EmitBody.safeParse(body).error?.issues.map((i) => i.path.join('.')) ?? [];

describe('Acta de entrega: validación', () => {
  it('el borrador solo exige el tipo', () => {
    expect(DraftBody.parse({ type: 'final' })).toEqual({ type: 'final' });
    expect(DraftBody.safeParse({}).success).toBe(false);
  });

  it('emitir exige estados, firmas válidas y aceptación', () => {
    expect(paths(complete)).toEqual([]);
    expect(paths({ ...complete, items: [{ label: 'Pintura', status: null }] })).toEqual(['items']);
    expect(paths({ ...complete, accepted: false })).toEqual(['accepted']);
    expect(paths({ ...complete, clientSignature: 'https://evil.test/a.png' })).toEqual(['clientSignature']);
    expect(paths({ ...complete, deliveryDate: '2026-02-30' })).toEqual(['deliveryDate']);
  });

  it('con observados pide observaciones y fecha de corrección no anterior a la entrega', () => {
    const observed = { ...complete, items: [{ label: 'Pintura', status: 'observed' as const }] };
    expect(paths(observed)).toEqual(['observations', 'remediationDate']);
    expect(paths({ ...observed, observations: '<p><br></p>', remediationDate: '2026-12-21' })).toEqual(['observations']);
    expect(paths({ ...observed, observations: 'x', remediationDate: '2026-12-19' })).toEqual(['remediationDate']);
    expect(paths({ ...observed, observations: 'x', remediationDate: '2026-12-20' })).toEqual([]);
  });

  it('limpia el HTML de las observaciones', () => {
    expect(DraftBody.parse({ type: 'partial', observations: '<p>ok<script>x()</script></p>' }).observations).toBe('<p>ok</p>');
  });
});

function serviceFor(status: string) {
  const repo = {
    transaction: (fn: (tx: unknown) => unknown) => fn({}),
    projectStatus: vi.fn(async () => status),
    findDraft: vi.fn(async () => null),
    memberName: vi.fn(async () => 'Luis'),
    countFiles: vi.fn(async () => 0),
    nextNumber: vi.fn(async () => 'ACT-2026-001'),
    insert: vi.fn(async () => ({ id: 'a1' })),
    createFile: vi.fn(),
    createDailyLog: vi.fn(),
  };
  const closeouts = { closeWithin: vi.fn() };
  const timeclock = { closeExpired: vi.fn() };
  return { repo, closeouts, service: new DeliveryActsService(repo as never, closeouts as never, timeclock as never) };
}
const emit = (service: DeliveryActsService, over: Record<string, unknown> = {}) =>
  service.emit('t1', PROJECT, USER, EmitBody.parse({ ...complete, ...over }), { ip: '1', userAgent: 'x' });

describe('Acta de entrega: datos del cliente', () => {
  const client = {
    id: 'c1', name: 'Ana SAS', documentType: 'NIT', documentNumber: '900', phone: '300', email: 'a@x.co', address: 'Cra 1',
    city: 'Cali', department: 'Valle', linked: true, contacts: [{ name: 'Bea', jobTitle: null }],
  };
  const service = new DeliveryActsService(
    { projectStatus: async () => 'active', list: async () => ({ items: [], draft: null }), client: async () => client } as never,
    {} as never,
    {} as never,
  );

  it('sin projects.manage solo viajan name y linked', async () => {
    expect((await service.list('t1', PROJECT, false)).client).toEqual({
      id: null, name: 'Ana SAS', documentType: null, documentNumber: null, phone: null, email: null, address: null,
      city: null, department: null, linked: true, contacts: [],
    });
    expect((await service.list('t1', PROJECT, true)).client).toEqual(client);
  });
});

describe('Acta de entrega: reglas', () => {
  it.each(['completed', 'liquidated', 'cancelled'])('obra %s: ni borrador, ni emisión, ni archivos', async (status) => {
    const { service, repo } = serviceFor(status);
    const closed = { status: 409, code: 'PROJECT_CLOSED' };
    await expect(service.saveDraft('t1', PROJECT, USER, { type: 'partial' })).rejects.toMatchObject(closed);
    await expect(emit(service)).rejects.toMatchObject(closed);
    await expect(service.uploadFile('t1', PROJECT, USER, {} as never)).rejects.toMatchObject(closed);
    expect(repo.insert).not.toHaveBeenCalled();
  });

  it('parcial: solo en ejecución o revisión, sin cierre', async () => {
    await expect(emit(serviceFor('planning').service)).rejects.toMatchObject({ code: 'PROJECT_NOT_DELIVERABLE' });
    const { service, closeouts, repo } = serviceFor('active');
    await emit(service);
    expect(closeouts.closeWithin).not.toHaveBeenCalled();
    expect(repo.insert).toHaveBeenCalledOnce();
    expect(repo.createDailyLog).toHaveBeenCalledWith('t1', PROJECT, USER, { id: 'a1' }, {});
  });

  it('final: cierra con quien recibe como firmante, y si el cierre falla no guarda el acta', async () => {
    const ok = serviceFor('review');
    await emit(ok.service, { type: 'final', observations: 'Todo bien' });
    expect(ok.closeouts.closeWithin).toHaveBeenCalledWith(
      {}, 't1', PROJECT, USER,
      expect.objectContaining({ signerName: 'Ana Ruiz', deliveryNotes: 'Todo bien', deliveryDate: '2026-12-20' }),
    );
    const blocked = serviceFor('review');
    blocked.closeouts.closeWithin.mockRejectedValue(new Error('pendientes'));
    await expect(emit(blocked.service, { type: 'final' })).rejects.toThrow('pendientes');
    expect(blocked.repo.insert).not.toHaveBeenCalled();
  });

  it('rechaza adjuntos de otra obra o desconocidos', async () => {
    const { service } = serviceFor('active');
    for (const url of [`/crm/projects/${USER}/delivery-acts/files/${USER}`, `/crm/projects/${PROJECT}/delivery-acts/files/${USER}`, 'https://evil.test/a'])
      await expect(emit(service, { attachments: [url] })).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });
});

describe('Acta de entrega: PDF', () => {
  it('lleva lista, adjuntos y ambas firmas, escapados y sin costos', async () => {
    const company: CompanyIdentity = { name: 'Acme', taxId: null, tagline: 'Obras', phone: null, email: null, website: null, location: null, brandColor: null, logo: null, footerNote: null };
    const row: DeliveryActRow = {
      number: 'ACT-2026-001', type: 'partial', delivery_date: '2026-12-20', warranty_months: 12, warranty_until: '2027-12-20',
      delivered_by_name: 'Luis', receiver_name: 'Ana', receiver_id_number: 'CC 1', receiver_role: 'Propietaria',
      items: [{ label: '<b>Pintura</b>', status: 'observed' }], observations: '<p>Retoque<script>x()</script></p>',
      remediation_date: '2026-12-30', contractor_signature: SIGNATURE, client_signature: SIGNATURE,
      project_name: 'Cocina', project_code: 'O1', client_name: 'Ana', address: null, attachment_names: ['<plano>.pdf'],
    };
    const html = await new TemplateEngineService({ appEnv: 'test' } as unknown as AppConfig).render('delivery-act', buildDeliveryActView(row, company));
    expect(html).toContain('<p>Retoque</p>');
    expect(html).toContain('Con observación');
    expect(html).toContain('30 de diciembre de 2026');
    expect(html).toContain('&lt;plano&gt;.pdf');
    expect(html.match(/<img src="data:image\/png/g)).toHaveLength(2);
    expect(html).not.toMatch(/<script|<b>Pintura|saldo|margen|costo|\$\s?\d/i);
  });
});

function zip(...names: string[]) {
  const entries = names.map((name) => {
    const header = Buffer.alloc(46);
    header.writeUInt32LE(0x02014b50, 0);
    header.writeUInt16LE(name.length, 28);
    return Buffer.concat([header, Buffer.from(name)]);
  });
  const directory = Buffer.concat(entries);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(names.length, 10);
  end.writeUInt32LE(local.length, 16);
  return Buffer.concat([local, directory, end]);
}

describe('Acta de entrega: archivos', () => {
  it('admite DOCX sin macros; rechaza otros ZIP', () => {
    expect(detectActFileMime(zip('[Content_Types].xml', 'word/document.xml'))).toBe(DOCX_MIME);
    expect(detectActFileMime(zip('word/document.xml', 'word/vbaProject.bin'))).toBeNull();
    expect(detectActFileMime(zip('xl/workbook.xml', 'password/word.txt'))).toBeNull();
    expect(detectActFileMime(Buffer.from('PK\x03\x04 word/'))).toBeNull();
  });

  it('las imágenes conservan su tope; PDF y Word no', () => {
    expect(exceedsActImageLimit('image/png', 3 << 20)).toBe(true);
    expect(exceedsActImageLimit('application/pdf', 14 << 20)).toBe(false);
    expect(exceedsActImageLimit(DOCX_MIME, 14 << 20)).toBe(false);
  });
});
