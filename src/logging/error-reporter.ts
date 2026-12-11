import { Inject, Injectable, Logger } from '@nestjs/common';
import { APP_CONFIG } from '../config/config.js';
import type { AppConfig } from '../config/config.js';

const SQLSTATE_RE = /^[0-9A-Z]{5}$/;

/** Atributos del log de error 500 (equivalente a responseWriter.ReportError de Go). Sin detalle en production. */
export function errorAttrs(
  err: unknown,
  requestId: string | undefined,
  trace: boolean,
): Record<string, unknown> {
  const code = (err as { code?: unknown } | null)?.code;
  if (typeof code === 'string' && SQLSTATE_RE.test(code)) {
    const pg = err as { message?: string; detail?: string; where?: string };
    const attrs: Record<string, unknown> = {
      request_id: requestId,
      error_type: 'postgres',
      sqlstate: code,
    };
    if (code === '42P01') {
      attrs.causa = 'PostgreSQL no encuentra una tabla o vista';
      attrs.siguiente_paso =
        'Verifica la base de datos activa y las migraciones aplicadas';
    }
    if (trace) {
      attrs.postgres_message = pg.message;
      attrs.postgres_detail = pg.detail;
      attrs.postgres_where = pg.where;
    }
    return attrs;
  }

  const attrs: Record<string, unknown> = {
    request_id: requestId,
    error_type: 'internal',
  };
  if (trace && err !== undefined && err !== null) {
    attrs.error_detail = err instanceof Error ? err.message : String(err);
  }
  return attrs;
}

@Injectable()
export class ErrorReporter {
  private readonly logger = new Logger('HTTP');

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  report(err: unknown, requestId?: string): void {
    this.logger.error(
      'http_internal_error',
      errorAttrs(err, requestId, this.config.appEnv === 'development'),
    );
  }
}
