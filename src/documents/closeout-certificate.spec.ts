import { describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '../config/config.js';
import { buildCloseoutView, safeSignature } from './builders/closeout.builder.js';
import { DocumentsService } from './documents.service.js';
import type { CloseoutCertificateRow, CompanyIdentity } from './documents.types.js';
import { TemplateEngineService } from './template-engine.service.js';

const svg = (inner: string) =>
  `data:image/svg+xml;base64,${Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 180" fill="none" stroke="#0F172A" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`).toString('base64')}`;
const DRAWN = svg('<path d="M1 2L3.5 -4" /><path d="M5 6h0.1" />');

const company: CompanyIdentity = { name: 'Acme', taxId: null, tagline: 'Obras', phone: null, email: null, website: null, location: null, brandColor: null, logo: null, footerNote: null };
const row: CloseoutCertificateRow = {
  project_name: 'Cocina <script>alert(1)</script>',
  project_code: 'OBR-1',
  client_name: 'Ana',
  address: 'Cra 1',
  delivered_at: '2026-12-20T15:00:00Z',
  delivery_notes: 'Entrega <img src=x>',
  warranty_months: 12,
  warranty_until: '2027-12-20T15:00:00Z',
  signer_name: 'Ana Ruiz',
  signer_id_number: 'CC 123',
  client_signature: 'data:image/png;base64,iVBORw0KGgo=',
};

describe('Acta de entrega en PDF', () => {
  it('admite PNG, JPEG y la firma dibujada; descarta lo demás', () => {
    expect(safeSignature('data:image/png;base64,AAAA')).not.toBeNull();
    expect(safeSignature('data:image/jpeg;base64,AAAA')).not.toBeNull();
    expect(safeSignature(DRAWN)).toBe(DRAWN);
    for (const bad of [null, 'https://evil.test/a.png', svg('<script>alert(1)</script>'), svg('<image href="file:///etc" />')])
      expect(safeSignature(bad)).toBeNull();
  });

  it('escapa el texto y no lleva importes, costos ni saldos', async () => {
    const templates = new TemplateEngineService({ appEnv: 'test' } as unknown as AppConfig);
    const html = await templates.render('closeout-certificate', buildCloseoutView(row, company));
    expect(html).toContain('Acta de entrega');
    expect(html).toContain('CC 123');
    expect(html).toContain('12 meses');
    expect(html).toContain('<img src="data:image/png;base64,iVBORw0KGgo="');
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<img src=x>');
    expect(html).not.toMatch(/\$\s?\d|saldo|margen|costo/i);
  });

  it('404 si la obra no se ha entregado', async () => {
    const service = new DocumentsService({ closeoutCertificate: vi.fn(async () => null) } as never, {} as never, {} as never, {} as never);
    await expect(service.closeoutCertificate('t1', 'p1')).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
  });
});
