import type { AuthContext } from './auth-context.js';

/**
 * RN-001: sin budgets.margins.view (p. ej. el residente de obra) la API no entrega costos, márgenes ni
 * precios de venta. Los importes ocultos viajan como 0 (misma forma de respuesta).
 */
export const canViewMargins = (auth: AuthContext): boolean => auth.hasPermission('budgets.margins.view');

/** Devuelve `value` tal cual a quien ve márgenes; al resto, su versión redactada. */
export function forViewer<T>(auth: AuthContext, value: T, redact: (v: T) => T): T {
  return canViewMargins(auth) ? value : redact(value);
}

/** Pone en 0 los campos indicados (los ausentes siguen ausentes). */
export function zero<T extends object>(value: T, ...keys: (keyof T)[]): T {
  const out = { ...value } as Record<keyof T, unknown>;
  for (const key of keys) if (key in out) out[key] = 0;
  return out as T;
}
