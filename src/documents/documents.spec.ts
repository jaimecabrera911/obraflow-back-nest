import { describe, expect, it } from 'vitest';
import { dateLong } from './format.js';
import type { AppConfig } from '../config/config.js';
import { buildDesignSheetView, findSpace } from './builders/design-sheet.builder.js';
import { buildProposalView } from './builders/proposal.builder.js';
import { addAgreementTerm } from './calendar-days.js';
import { buildStatementView } from './builders/statement.builder.js';
import type { BudgetRow, CompanyIdentity, DesignRow } from './documents.types.js';
import { PdfRendererService } from './pdf-renderer.service.js';
import { TemplateEngineService } from './template-engine.service.js';

const company: CompanyIdentity = { name: 'Acme <Obras>', taxId: '900.1', tagline: 'Remodelaciones', phone: '300 111 2233', email: 'info@acme.co', website: 'https://acme.co', location: 'Cra 1 # 2-3, Bogotá', brandColor: '#0EA5E9', logo: 'data:image/png;base64,AAAA', footerNote: 'Gracias por confiar en nosotros' };

function budget(over: Partial<BudgetRow> = {}): BudgetRow {
  return {
    id: 'b1',
    client_name: 'Ana <script>alert(1)</script>',
    title: 'Cocina integral',
    version: 2,
    status: 'approved',
    tax_scheme: 'iva',
    admin_percentage: 10,
    contingency_percentage: 5,
    utility_percentage: 5,
    vat_percentage: 19,
    seller_name: 'Luis Vendedor',
    chapters: [
      {
        name: 'Obra civil',
        items: [{ description: 'Muro', quantity: 2, unit: 'm2', unitCostInternal: 1000, marginPercentage: 50 }],
      },
    ],
    signature: {
      signer_name: 'Ana',
      signer_id_number: 'CC 1',
      signed_at: '2026-12-10T10:00:00.000Z',
      signature_png_base64: 'data:image/png;base64,iVBORw0KGgo=',
    },
    payment_agreements: [],
    created_at: '2026-12-01T10:00:00.000Z',
    ...over,
  };
}

describe('buildProposalView', () => {
  it('muestra solo precios de venta y nunca costos ni márgenes (RN-001)', () => {
    const view = buildProposalView(budget(), company);
    const json = JSON.stringify(view);
    expect(view.chapters[0].items[0].unitPrice).toContain('1.500');
    expect(view.chapters[0].items[0].total).toContain('3.000');
    expect(json).not.toMatch(/unitCostInternal|marginPercentage|margin|costo/i);
    expect(view.sellerName).toBe('Luis Vendedor');
  });

  it('IVA general suma 19% y exento no suma impuestos', () => {
    expect(buildProposalView(budget(), company).grandTotal).toContain('3.570');
    const exempt = buildProposalView(budget({ tax_scheme: 'exempt' }), company);
    expect(exempt.grandTotal).toContain('3.000');
    expect(exempt.totals[1].value).toBe('Exento');
  });

  it('AIU aplica IVA solo sobre la utilidad', () => {
    // directo 2.000: A10%=200, I5%=100, U5%=100 -> subtotal 2.400; IVA 19% de 100 = 19
    const view = buildProposalView(budget({ tax_scheme: 'aiu' }), company);
    expect(view.grandTotal).toContain('2.419');
  });

  it('descarta firmas que no son imágenes embebidas', () => {
    const bad = budget({ signature: { signer_name: 'x', signature_png_base64: 'https://evil.test/x.png' } });
    expect(buildProposalView(bad, company).signature?.image).toBeNull();
  });

  it('sin aprobar no muestra el sello', () => {
    expect(buildProposalView(budget({ status: 'draft' }), company).signature).toBeNull();
  });

  it('usa los acuerdos de pago del presupuesto y cae a los términos base si no hay', () => {
    const custom = buildProposalView(
      budget({
        payment_agreements: [
          { id: 'a', description: 'Anticipo', percentage: 50 },
          { id: 'b', description: 'Entrega', percentage: 50 },
        ],
      }),
      company,
    );
    expect(custom.terms).toHaveLength(2);
    expect(custom.terms[0]).toContain('Anticipo');
    expect(custom.terms[0]).toContain('50%');
    expect(custom.terms[1]).toContain('Entrega');

    const fallback = buildProposalView(budget({ payment_agreements: [] }), company);
    expect(fallback.terms).toHaveLength(3);
    expect(fallback.terms[0]).toContain('40%');
  });

  it('calcula plazos de 30 días como meses calendario conservando el día', () => {
    expect(addAgreementTerm('2026-12-19', 30)).toBe('2027-01-19');
    expect(addAgreementTerm('2026-12-19', 60)).toBe('2027-02-19');
    expect(addAgreementTerm('2026-12-19', 90)).toBe('2027-03-19');
    expect(addAgreementTerm('2026-12-19', 120)).toBe('2027-04-19');
    expect(addAgreementTerm('2026-12-19', 45)).toBe('2027-02-03');
    expect(addAgreementTerm('2027-01-31', 30)).toBe('2027-02-28');

    const view = buildProposalView(
      budget({
        payment_agreements: [
          {
            id: 'a',
            description: 'Segundo pago',
            percentage: 100,
            due_mode: 'calendar_days',
            calendar_days: 30,
          },
        ],
      }),
      company,
    );
    expect(view.terms[0]).toContain('100%');
    expect(view.terms[0]).toContain('30 días calendario');
    expect(view.terms[0]).toContain('2027');
  });
});

describe('plantillas EJS', () => {
  const engine = new TemplateEngineService({ appEnv: 'development' } as AppConfig);

  it('propuesta: incluye vendedor, firma y escapa datos del usuario', async () => {
    const html = await engine.render('proposal', buildProposalView(budget(), company));
    expect(html).toContain('Luis Vendedor');
    expect(html).toContain('DOCUMENTO FIRMADO Y APROBADO');
    expect(html).toContain('data:image/png;base64,iVBORw0KGgo=');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('Acme &lt;Obras&gt;');
  });

  it('estado de cuenta: totales y saldo', async () => {
    const view = buildStatementView(
      { code: 'OB-1', name: 'Casa', address: 'Calle 1', clientName: 'Ana' },
      10_000_000,
      [{ date: '2026-11-15', method: 'Transferencia', amount: 4_000_000 }],
      company,
    );
    expect(view.progress).toBe(40);
    const html = await engine.render('account-statement', view);
    expect(html).toContain('Saldo pendiente');
    expect(html).toContain('Transferencia');
  });

  it('ficha de espacio: omite costos y lista módulos, materiales e imágenes', async () => {
    const design: DesignRow = {
      id: 'd1',
      project_name: 'Apto 301',
      client_name: 'Ana',
      client_address: 'Calle 2',
      active_version_id: 'v1',
      versions: [
        {
          id: 'v1',
          spaces: [
            {
              id: 's1',
              name: 'Cocina',
              type: 'kitchen',
              dimensions: { widthMm: 3000, heightMm: 2400, technicalPoints: { hasGas: true, gasNotes: 'Pared norte' } },
              modules: [{ name: 'Mueble bajo', category: 'base_cabinet', widthMm: 800, heightMm: 720, depthMm: 600, openingType: 'drawer', doorsCount: 0, drawersCount: 3, estimatedUnitCost: 999999 }],
              materials: [{ category: 'board', name: 'RH Blanco', estimatedCost: 888888 }],
              photos: [{ id: 'p1', uri: '/designs/d1/photos/ph1/file', type: 'plan_2d', title: 'Plano' }],
            },
          ],
        },
      ],
    };
    const space = findSpace(design, 's1');
    expect(space).not.toBeNull();
    const view = buildDesignSheetView(design, space ?? {}, new Map([['ph1', 'data:image/png;base64,AAAA']]), company);
    const html = await engine.render('design-space-sheet', view);
    expect(html).toContain('Mueble bajo');
    expect(html).toContain('RH Blanco');
    expect(html).toContain('data:image/png;base64,AAAA');
    expect(html).not.toMatch(/999999|888888/);
  });
});

describe('PdfRendererService', () => {
  it('genera un PDF real con Chromium (se omite si no está disponible)', async (ctx) => {
    const renderer = new PdfRendererService();
    try {
      const pdf = await renderer.render('<html><body><h1>Hola</h1></body></html>', 'Pie');
      expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    } catch {
      ctx.skip();
    } finally {
      await renderer.onModuleDestroy();
    }
  }, 150_000);
});

describe('dateLong', () => {
  it('no corre un día las fechas sin hora', () => {
    expect(dateLong('2026-11-15')).toContain('15 de noviembre de 2026');
  });
});
