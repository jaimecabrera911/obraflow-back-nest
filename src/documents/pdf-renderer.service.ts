import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import puppeteer, { type Browser } from 'puppeteer';
import { ApiError } from '../common/http/api-error.js';

const MAX_CONCURRENT = 3;
const RENDER_TIMEOUT_MS = 30_000;

const escapeHtml = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

/**
 * HTML -> PDF con Chromium. Un navegador compartido (se lanza al primer uso), una página aislada
 * por documento, JavaScript y red desactivados: el HTML solo puede usar contenido embebido (data:).
 * En contenedores sin usuario sandbox, exportar PUPPETEER_NO_SANDBOX=true.
 */
@Injectable()
export class PdfRendererService implements OnModuleDestroy {
  private readonly logger = new Logger(PdfRendererService.name);
  private browser: Promise<Browser> | null = null;
  private active = 0;
  private readonly waiters: (() => void)[] = [];

  private getBrowser(): Promise<Browser> {
    if (!this.browser) {
      this.browser = puppeteer
        .launch({
          headless: true,
          args: process.env.PUPPETEER_NO_SANDBOX === 'true' ? ['--no-sandbox', '--disable-setuid-sandbox'] : [],
        })
        .then((b) => {
          b.on('disconnected', () => {
            this.browser = null;
          });
          return b;
        })
        .catch((err: unknown) => {
          this.browser = null;
          throw err;
        });
    }
    return this.browser;
  }

  private async acquire(): Promise<void> {
    if (this.active < MAX_CONCURRENT) {
      this.active++;
      return;
    }
    await new Promise<void>((resolve) => this.waiters.push(resolve));
  }

  private release(): void {
    const next = this.waiters.shift();
    if (next) next();
    else this.active--;
  }

  async render(html: string, footerLabel: string): Promise<Buffer> {
    await this.acquire();
    try {
      const browser = await this.getBrowser();
      const page = await browser.newPage();
      try {
        await page.setJavaScriptEnabled(false);
        await page.setRequestInterception(true);
        page.on('request', (req) => {
          const url = req.url();
          if (url.startsWith('data:') || url === 'about:blank') void req.continue();
          else void req.abort();
        });
        await page.setContent(html, { waitUntil: 'load', timeout: RENDER_TIMEOUT_MS });
        const pdf = await page.pdf({
          format: 'A4',
          printBackground: true,
          margin: { top: '16mm', right: '14mm', bottom: '18mm', left: '14mm' },
          displayHeaderFooter: true,
          headerTemplate: '<span></span>',
          footerTemplate: `<div style="font-size:8px;width:100%;padding:0 14mm;color:#64748B;display:flex;justify-content:space-between;font-family:Arial,sans-serif"><span>${escapeHtml(footerLabel)}</span><span>Página <span class="pageNumber"></span> de <span class="totalPages"></span></span></div>`,
          timeout: RENDER_TIMEOUT_MS,
        });
        return Buffer.from(pdf);
      } finally {
        await page.close().catch(() => undefined);
      }
    } catch (err) {
      this.logger.error(`No se pudo generar el PDF: ${err instanceof Error ? err.message : String(err)}`);
      throw new ApiError(503, 'PDF_UNAVAILABLE', 'No se pudo generar el PDF. Intenta de nuevo en unos minutos.');
    } finally {
      this.release();
    }
  }

  async onModuleDestroy(): Promise<void> {
    const b = await this.browser?.catch(() => null);
    await b?.close().catch(() => undefined);
  }
}
