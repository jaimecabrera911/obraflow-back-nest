import { existsSync } from 'node:fs';

/** Token de inyección de la configuración validada (ver `ConfigModule`). */
export const APP_CONFIG = Symbol('APP_CONFIG');

export interface AppConfig {
  nodeEnv: 'development' | 'test' | 'production';
  appEnv: 'development' | 'production';
  port: number;
  databaseUrl: string;
  appUrl: string;
  jwtSecret: string;
  jwtAccessTtl: number;
  mailTransport: 'file' | 'smtp';
  smtpUrl: string;
  smtpTlsInsecure: boolean;
  mailFrom: string;
  defaultCurrency: string;
  /** Identidad opcional del emisor en documentos PDF. */
  companyTaxId: string;
  companyTagline: string;
}

export class ConfigError extends Error {}

const CONFIGURATION_KEYS = [
  'NODE_ENV',
  'PORT',
  'DATABASE_URL',
  'APP_URL',
  'JWT_SECRET',
  'JWT_ACCESS_TTL',
  'MAIL_TRANSPORT',
  'SMTP_URL',
  'DEFAULT_CURRENCY',
  'TRUSTED_PROXY_HOPS',
];

const CURRENCY_RE = /^[A-Z]{3}$/;
const INT_RE = /^[+-]?\d+$/;

/** Equivalente a `%q` de Go para cadenas simples. */
const quote = (value: string): string => JSON.stringify(value);

/** Equivalente a strconv.Atoi: devuelve null si no es un entero válido. */
function atoi(value: string): number | null {
  if (!INT_RE.test(value)) return null;
  const n = Number(value);
  return Number.isSafeInteger(n) ? n : null;
}

/** Equivalente a url.ParseRequestURI + Scheme y Host no vacíos. */
function isAbsoluteUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol !== '' && url.host !== '';
  } catch {
    return false;
  }
}

/**
 * Valida la configuración con un lookup puro (equivalente a LoadFromLookup).
 * Lanza `ConfigError` con el mismo mensaje que Go. Una variable vacía cuenta como ausente.
 */
export function loadConfig(
  lookup: (key: string) => string | undefined,
): AppConfig {
  const get = (key: string, fallback: string): string => {
    const value = lookup(key);
    return value !== undefined && value !== '' ? value : fallback;
  };
  const errs: string[] = [];

  const nodeEnv = get('NODE_ENV', 'development');
  if (!['development', 'test', 'production'].includes(nodeEnv)) {
    errs.push(
      `NODE_ENV must be development, test, or production (got ${quote(nodeEnv)})`,
    );
  }

  // Un solo interruptor: NODE_ENV. Solo production cambia el comportamiento.
  const appEnv: AppConfig['appEnv'] =
    nodeEnv === 'production' ? 'production' : 'development';

  const portStr = get('PORT', '3000');
  const port = atoi(portStr);
  if (port === null || port <= 0) {
    errs.push(`PORT must be a positive integer (got ${quote(portStr)})`);
  }

  const databaseUrl = get('DATABASE_URL', '').trim();
  if (databaseUrl === '') errs.push('DATABASE_URL is required');

  let appUrl = get('APP_URL', '').trim();
  if (appUrl === '') {
    errs.push('APP_URL is required');
  } else if (!isAbsoluteUrl(appUrl)) {
    errs.push(`APP_URL must be a valid URL (got ${quote(appUrl)})`);
  }
  appUrl = appUrl.replace(/\/+$/, '');

  const jwtSecret = get('JWT_SECRET', '');
  // Go mide bytes (len de string), no caracteres.
  if (Buffer.byteLength(jwtSecret, 'utf8') < 32) {
    errs.push('JWT_SECRET must be at least 32 characters');
  }

  const ttlStr = get('JWT_ACCESS_TTL', '900');
  const jwtAccessTtl = atoi(ttlStr);
  if (jwtAccessTtl === null || jwtAccessTtl <= 0) {
    errs.push(
      `JWT_ACCESS_TTL must be a positive integer (got ${quote(ttlStr)})`,
    );
  }

  const mailTransport = get('MAIL_TRANSPORT', 'file');
  if (mailTransport !== 'file' && mailTransport !== 'smtp') {
    errs.push(
      `MAIL_TRANSPORT must be file or smtp (got ${quote(mailTransport)})`,
    );
  }

  const smtpUrl = get('SMTP_URL', '').trim();
  if (mailTransport === 'smtp' && smtpUrl === '') {
    errs.push('SMTP_URL is required when MAIL_TRANSPORT=smtp');
  }

  const smtpTlsInsecure =
    get('SMTP_TLS_INSECURE', 'false').toLowerCase() === 'true';
  const mailFrom = get('MAIL_FROM', 'ObraFlow <no-reply@obraflow.local>');

  const defaultCurrency = get('DEFAULT_CURRENCY', 'COP').trim().toUpperCase();
  if (!CURRENCY_RE.test(defaultCurrency)) {
    errs.push(
      `DEFAULT_CURRENCY must be a 3-letter ISO code (got ${quote(defaultCurrency)})`,
    );
  }

  const hopsStr = get('TRUSTED_PROXY_HOPS', '0');
  const hops = atoi(hopsStr);
  if (hops === null || hops < 0) {
    errs.push(`TRUSTED_PROXY_HOPS must be a non-negative integer (got ${quote(hopsStr)})`);
  }

  if (errs.length > 0) {
    throw new ConfigError(`invalid environment:\n${errs.join('\n')}`);
  }

  return {
    nodeEnv: nodeEnv as AppConfig['nodeEnv'],
    appEnv,
    port: port as number,
    databaseUrl,
    appUrl,
    jwtSecret,
    jwtAccessTtl: jwtAccessTtl as number,
    mailTransport: mailTransport as AppConfig['mailTransport'],
    smtpUrl,
    smtpTlsInsecure,
    mailFrom,
    defaultCurrency,
    companyTaxId: get('COMPANY_TAX_ID', '').trim(),
    companyTagline: get('COMPANY_TAGLINE', '').trim(),
  };
}

/** Claves de configuración presentes en el mensaje de error (sin valores). Equivalente a InvalidKeys. */
export function invalidKeys(err: unknown): string[] {
  if (!(err instanceof Error)) return [];
  return CONFIGURATION_KEYS.filter((key) => err.message.includes(key));
}

/** Carga `.env` del directorio actual si existe. No sobrescribe variables ya definidas (como godotenv). */
export function loadEnvFile(): void {
  if (existsSync('.env')) process.loadEnvFile('.env');
}
