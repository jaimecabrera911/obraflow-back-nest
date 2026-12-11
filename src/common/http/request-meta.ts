import type { Request } from 'express';
import type { AuthContext } from '../../security/auth-context.js';

/** Campos que el core añade a la petición Express. */
export interface RequestMeta {
  /** UUID de la petición (cabecera X-Request-Id). */
  requestId?: string;
  /** Cuerpo crudo (Nest lo registra con rawBody: true). Longitud 0 = petición sin cuerpo. */
  rawBody?: Buffer;
  /** Rellenado por SecurityGuard cuando la ruta exige autenticación. */
  auth?: AuthContext;
}

/** Petición Express con los campos del core. */
export type AppRequest = Request & RequestMeta;
