import { Inject, Injectable } from '@nestjs/common';
import { ApiError } from '../common/http/api-error.js';
import { APP_CONFIG } from '../config/config.js';
import type { AppConfig } from '../config/config.js';
import { buildCloseoutView } from './builders/closeout.builder.js';
import { buildDeliveryActView } from './builders/delivery-act.builder.js';
import { buildDesignSheetView, findSpace, photoRefs } from './builders/design-sheet.builder.js';
import { buildProposalView } from './builders/proposal.builder.js';
import { buildStatementView } from './builders/statement.builder.js';
import type { StatementBodyInput } from './documents.schemas.js';
import type { CompanyIdentity } from './documents.types.js';
import { DocumentsRepository } from './documents.repository.js';
import { safeFileName } from './format.js';
import { PdfRendererService } from './pdf-renderer.service.js';
import { TemplateEngineService } from './template-engine.service.js';

export interface PdfFile {
  buffer: Buffer;
  fileName: string;
}

const MAX_SHEET_IMAGES = 8;

@Injectable()
export class DocumentsService {
  constructor(
    private readonly repo: DocumentsRepository,
    private readonly templates: TemplateEngineService,
    private readonly renderer: PdfRendererService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  private async company(tenantId: string): Promise<CompanyIdentity> {
    const t = await this.repo.tenantProfile(tenantId);
    const logo = t && (t.image_data || t.storage_key) ? await this.repo.tenantLogo(t) : null;
    const place = [t?.address, t?.city, t?.department].filter(Boolean).join(', ');
    return {
      name: t?.legal_name || t?.name || 'ObraFlow',
      taxId: t?.tax_id || this.config.companyTaxId || null,
      tagline: t?.tagline || this.config.companyTagline || 'Presupuestos y gestión de obra',
      phone: t?.phone ?? null,
      email: t?.email ?? null,
      website: t?.website ?? null,
      location: place || null,
      brandColor: t?.brand_color && /^#[0-9a-fA-F]{6}$/.test(t.brand_color) ? t.brand_color : null,
      logo: logo ? `data:${logo.contentType};base64,${logo.data.toString('base64')}` : null,
      footerNote: t?.document_footer ?? null,
    };
  }

  private async pdf(template: string, data: Record<string, unknown>, footer: string, fileName: string): Promise<PdfFile> {
    const html = await this.templates.render(template, data);
    return { buffer: await this.renderer.render(html, footer), fileName: `${safeFileName(fileName)}.pdf` };
  }

  async proposal(tenantId: string, budgetId: string): Promise<PdfFile> {
    const budget = await this.repo.budget(tenantId, budgetId);
    if (!budget) throw new ApiError(404, 'NOT_FOUND', 'El presupuesto no existe');
    const company = await this.company(tenantId);
    const view = buildProposalView(budget, company);
    return this.pdf('proposal', view, `${company.name} · Propuesta comercial`, `Propuesta ${budget.title}`);
  }

  async closeoutCertificate(tenantId: string, projectId: string): Promise<PdfFile> {
    const row = await this.repo.closeoutCertificate(tenantId, projectId);
    if (!row) throw new ApiError(404, 'NOT_FOUND', 'La obra no tiene acta de entrega');
    const company = await this.company(tenantId);
    const view = buildCloseoutView(row, company);
    return this.pdf('closeout-certificate', view, `${company.name} · Acta de entrega`, `Acta de entrega ${row.project_name}`);
  }

  async deliveryAct(tenantId: string, projectId: string, actId: string): Promise<PdfFile> {
    const row = await this.repo.deliveryAct(tenantId, projectId, actId);
    if (!row) throw new ApiError(404, 'NOT_FOUND', 'El acta no existe o no está firmada');
    const company = await this.company(tenantId);
    const view = buildDeliveryActView(row, company);
    return this.pdf('delivery-act', view, `${company.name} · ${view.kind} ${row.number}`, `${row.number} ${row.project_name}`);
  }

  async statement(tenantId: string, body: StatementBodyInput): Promise<PdfFile> {
    const project = { name: body.projectName, code: body.projectCode, address: body.address, clientName: body.clientName };
    const company = await this.company(tenantId);
    const view = buildStatementView(project, body.contractValue, body.payments, company);
    return this.pdf('account-statement', view, `${company.name} · Estado de cuenta`, `Estado de cuenta ${project.name}`);
  }

  async designSheet(tenantId: string, designId: string, spaceId: string): Promise<PdfFile> {
    const design = await this.repo.design(tenantId, designId);
    if (!design) throw new ApiError(404, 'NOT_FOUND', 'El proyecto de diseño no existe');
    const space = findSpace(design, spaceId);
    if (!space) throw new ApiError(404, 'NOT_FOUND', 'El espacio no existe');

    // Solo imágenes del propio diseño/tenant, embebidas como data URI (el render no tiene red).
    const images = new Map<string, string>();
    const candidates = photoRefs(space).filter((r) => r.kind === 'image' && r.photoId).slice(0, MAX_SHEET_IMAGES);
    for (const ref of candidates) {
      const file = await this.repo.imagePhoto(tenantId, designId, ref.photoId as string);
      if (file) images.set(ref.photoId as string, `data:${file.contentType};base64,${file.data.toString('base64')}`);
    }

    const company = await this.company(tenantId);
    const view = buildDesignSheetView(design, space, images, company);
    return this.pdf('design-space-sheet', view, `${company.name} · Ficha técnica`, `Ficha ${view.spaceName} ${design.project_name}`);
  }
}
