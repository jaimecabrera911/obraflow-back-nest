/** El token del portal viaja en la ruta: nunca debe quedar en logs, errores ni telemetría. */
export const PORTAL_TOKEN_IN_PATH = /(portal(?:\/|%2F))[A-Za-z0-9_-]{43}/gi;

export const scrubPortalTokens = (text: string): string => text.replace(PORTAL_TOKEN_IN_PATH, '$1[REDACTED]');

/** Opciones de NestJS Observe: las rutas públicas del portal no se trazan y el resto se enmascara. */
export const OBSERVE_PRIVACY = {
  http: { ignore: [/\/public\/portal(\/|$)/i] as RegExp[] },
  // Cubre el referer capturado y los mensajes de error de otras rutas.
  redaction: { patterns: [/[A-Za-z0-9_-]*portal(?:\/|%2F)[A-Za-z0-9_-]{43}/gi] as RegExp[] },
};
