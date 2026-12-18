import { validationError } from './api-error.js';

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

/** Equivalente a httpx.NewPaginationMeta. totalPages = total>0 && limit>0 ? ceil(total/limit) : 0. */
export function paginationMeta(
  page: number,
  limit: number,
  total: number,
): PaginationMeta {
  const totalPages = total > 0 && limit > 0 ? Math.ceil(total / limit) : 0;
  return { page, limit, total, totalPages };
}

/** Escapa `\`, `%` y `_` para usar en LIKE/ILIKE (equivalente a httpx.EscapeLike). */
export function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

function sqlState(err: unknown): unknown {
  return typeof err === 'object' && err !== null
    ? (err as { code?: unknown }).code
    : undefined;
}

/** SQLSTATE 23505 (unique_violation). */
export function isUniqueViolation(err: unknown): boolean {
  return sqlState(err) === '23505';
}

/** SQLSTATE 23503 (foreign_key_violation). */
export function isForeignKeyViolation(err: unknown): boolean {
  return sqlState(err) === '23503';
}

/** SQLSTATE 23001 (restrict_violation): lo que lanza ON DELETE RESTRICT, distinto de 23503. */
export function isRestrictViolation(err: unknown): boolean {
  return sqlState(err) === '23001';
}

const HEX32 = /^[0-9a-fA-F]{32}$/;
const HEX_DASHED =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

/**
 * Equivalente a httpx.ParseUUID / uuid.Parse de Go: acepta 36 caracteres con guiones,
 * 32 hex sin guiones, `{...}` y `urn:uuid:`. Devuelve la forma canónica en minúsculas.
 * Lanza 400 VALIDATION_ERROR con path "id" y el mensaje indicado.
 */
export function parseUuid(raw: string, message: string): string {
  let s = raw.trim();
  if (s.length === 45 && s.slice(0, 9).toLowerCase() === 'urn:uuid:')
    s = s.slice(9);
  else if (s.length === 38 && s.startsWith('{') && s.endsWith('}'))
    s = s.slice(1, -1);

  let hex: string | null = null;
  if (HEX_DASHED.test(s)) hex = s.replace(/-/g, '');
  else if (HEX32.test(s)) hex = s;

  if (hex === null) {
    throw validationError('Datos inválidos', [{ path: 'id', message }]);
  }
  const lower = hex.toLowerCase();
  return `${lower.slice(0, 8)}-${lower.slice(8, 12)}-${lower.slice(12, 16)}-${lower.slice(16, 20)}-${lower.slice(20)}`;
}

// Aproximación de mail.ParseAddress de Go para una dirección sin nombre visible ni ángulos.
const EMAIL_RE = /^[^\s@<>"()[\],;:\\]+@[^\s@<>"()[\],;:\\]+$/;

/**
 * Equivalente a httpx.ValidateEmail: trim + minúsculas, máx. 254 bytes, debe contener '.',
 * dominio sin puntos al inicio o al final. Devuelve la dirección normalizada o null.
 */
export function validateEmail(raw: string): string | null {
  const trimmed = raw.trim().toLowerCase();
  if (trimmed === '' || Buffer.byteLength(trimmed, 'utf8') > 254) return null;
  if (!EMAIL_RE.test(trimmed) || !trimmed.includes('.')) return null;
  const parts = trimmed.split('@');
  if (parts.length !== 2 || parts[0] === '' || parts[1] === '') return null;
  if (parts[1].startsWith('.') || parts[1].endsWith('.')) return null;
  return trimmed;
}

const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;
const PG_TIMESTAMP_RE =
  /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?\s*(Z|[+-]\d{2}(?::?\d{2})?)?$/i;

function fractionOf(digits: string | undefined): string {
  const trimmed = (digits ?? '').replace(/0+$/, '');
  return trimmed ? `.${trimmed}` : '';
}

/**
 * Formato de time.Time de Go en UTC (RFC3339Nano): fracción sin ceros finales y sufijo Z.
 * Acepta Date, timestamp crudo de PostgreSQL ("2026-12-10 09:22:31.123456+00", sin zona = UTC)
 * o fecha pura ("2026-12-10" -> "2026-12-10T00:00:00Z").
 */
export function isoUtc(v: string | Date): string;
export function isoUtc(v: string | Date | null | undefined): string | null;
export function isoUtc(v: string | Date | null | undefined): string | null {
  if (v === null || v === undefined) return null;

  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) throw new Error('isoUtc: fecha no válida');
    const iso = v.toISOString(); // YYYY-MM-DDTHH:mm:ss.sssZ
    return iso.slice(0, 19) + fractionOf(iso.slice(20, 23)) + 'Z';
  }

  if (DATE_ONLY_RE.test(v)) return `${v}T00:00:00Z`;

  const m = PG_TIMESTAMP_RE.exec(v);
  if (!m) {
    const parsed = new Date(v);
    if (Number.isNaN(parsed.getTime()))
      throw new Error(`isoUtc: fecha no válida: ${v}`);
    return isoUtc(parsed);
  }

  const [, y, mo, d, h, mi, s, frac, zone] = m;
  let offsetMinutes = 0;
  if (zone && zone.toUpperCase() !== 'Z') {
    const sign = zone[0] === '-' ? -1 : 1;
    const digits = zone.slice(1).replace(':', '');
    const hours = Number(digits.slice(0, 2));
    const minutes = digits.length > 2 ? Number(digits.slice(2, 4)) : 0;
    offsetMinutes = sign * (hours * 60 + minutes);
  }
  const utcMs =
    Date.UTC(
      Number(y),
      Number(mo) - 1,
      Number(d),
      Number(h),
      Number(mi),
      Number(s),
    ) -
    offsetMinutes * 60_000;
  const base = new Date(utcMs).toISOString().slice(0, 19);
  return `${base}${fractionOf(frac)}Z`;
}
