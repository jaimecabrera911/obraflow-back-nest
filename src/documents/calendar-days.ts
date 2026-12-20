/** Días calendario (corridos) y formato de fechas para documentos. */

interface DateParts {
  year: number;
  month: number;
  day: number;
}

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const BOGOTA_FORMAT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Bogota',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const SHORT_DATE = new Intl.DateTimeFormat('es-CO', {
  timeZone: 'UTC',
  day: '2-digit',
  month: 'short',
  year: 'numeric',
});

const pad = (value: number): string => String(value).padStart(2, '0');
const toIso = (parts: DateParts): string => `${parts.year}-${pad(parts.month)}-${pad(parts.day)}`;
const fromUtc = (date: Date): DateParts => ({
  year: date.getUTCFullYear(),
  month: date.getUTCMonth() + 1,
  day: date.getUTCDate(),
});
const toUtcDate = (parts: DateParts): Date => new Date(Date.UTC(parts.year, parts.month - 1, parts.day));

export function parseIsoDate(value: string): DateParts | null {
  const match = ISO_RE.exec((value ?? '').trim());
  if (!match) return null;
  const parts: DateParts = {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
  };
  const date = toUtcDate(parts);
  if (
    date.getUTCFullYear() !== parts.year ||
    date.getUTCMonth() !== parts.month - 1 ||
    date.getUTCDate() !== parts.day
  ) {
    return null;
  }
  return parts;
}

/** Fecha calendario en Colombia (America/Bogota) para un instante dado. */
export function toBogotaIsoDate(date: Date): string {
  const found: Partial<Record<Intl.DateTimeFormatPartTypes, string>> = {};
  for (const part of BOGOTA_FORMAT.formatToParts(date)) found[part.type] = part.value;
  return `${found.year ?? '0000'}-${found.month ?? '00'}-${found.day ?? '00'}`;
}

/** Fecha base del convenio: la firma de la propuesta o, si aún no se firma, hoy en Bogotá. */
export function getBogotaBaseDate(signedAt?: string | null, now: Date = new Date()): string {
  if (signedAt) {
    const parsed = new Date(signedAt);
    if (!Number.isNaN(parsed.getTime())) return toBogotaIsoDate(parsed);
  }
  return toBogotaIsoDate(now);
}

/** Suma N días calendario (corridos) a una fecha ISO. */
export function addCalendarDays(startIso: string, days: number): string | null {
  const start = parseIsoDate(startIso);
  if (!start || !Number.isFinite(days)) return null;
  const cursor = toUtcDate(start);
  cursor.setUTCDate(cursor.getUTCDate() + Math.trunc(days));
  return toIso(fromUtc(cursor));
}

function addMonthsClamped(startIso: string, months: number): string | null {
  const start = parseIsoDate(startIso);
  if (!start) return null;
  const totalMonths = start.year * 12 + (start.month - 1) + Math.trunc(months);
  const year = Math.floor(totalMonths / 12);
  const month0 = ((totalMonths % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate();
  const day = Math.min(start.day, lastDay);
  return toIso({ year, month: month0 + 1, day });
}

/**
 * Suma un plazo en días comerciales: cada bloque de 30 días equivale a un mes calendario
 * (conserva el día del mes) y los días sueltos se suman como días calendario.
 */
export function addAgreementTerm(startIso: string, days: number): string | null {
  if (!Number.isFinite(days) || days < 0) return null;
  const whole = Math.trunc(days);
  const months = Math.floor(whole / 30);
  const remainingDays = whole % 30;
  const afterMonths = addMonthsClamped(startIso, months);
  if (!afterMonths) return null;
  return remainingDays === 0 ? afterMonths : addCalendarDays(afterMonths, remainingDays);
}

export function formatShortDate(iso: string): string {
  const parts = parseIsoDate(iso);
  if (!parts) return iso;
  return SHORT_DATE.format(new Date(Date.UTC(parts.year, parts.month - 1, parts.day, 12)));
}
