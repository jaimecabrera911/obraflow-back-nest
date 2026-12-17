import { join } from 'node:path';
import { Inject, Injectable } from '@nestjs/common';
import ejs from 'ejs';
import { APP_CONFIG } from '../config/config.js';
import type { AppConfig } from '../config/config.js';

/** Carpeta de plantillas: junto al código compilado (nest-cli copia los .ejs a dist/). */
export const TEMPLATES_DIR = join(import.meta.dirname, 'templates');

@Injectable()
export class TemplateEngineService {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  /**
   * Renderiza `templates/<name>.ejs`. Todos los valores se escapan con `<%= %>`; los datos del
   * usuario nunca deben imprimirse con `<%- %>`.
   */
  render(name: string, data: Record<string, unknown>): Promise<string> {
    return ejs.renderFile(join(TEMPLATES_DIR, `${name}.ejs`), data, {
      cache: this.config.appEnv === 'production',
      rmWhitespace: false,
    });
  }
}
