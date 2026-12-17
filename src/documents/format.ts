/** Formato es-CO para documentos. Los builders entregan strings listos; las plantillas no calculan. */
const MONEY = new Intl.NumberFormat('es-CO', {
  style: 'currency',
  currency: 'COP',
  maximumFractionDigits: 0,
});
const NUMBER = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 2 });
const DATE = new Intl.DateTimeFormat('es-CO', {
  day: '2-digit',
  month: 'long',
  year: 'numeric',
  timeZone: 'America/Bogota',
});
const DATE_TIME = new Intl.DateTimeFormat('es-CO', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'America/Bogota',
});

export const money = (value: number): string => MONEY.format(Number.isFinite(value) ? value : 0);
export const num = (value: number): string => NUMBER.format(Number.isFinite(value) ? value : 0);

const DATE_UTC = new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: 'long', year: 'numeric', timeZone: 'UTC' });
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

export function dateLong(value: string | Date | null | undefined): string {
  const d = value ? new Date(value) : null;
  if (!d || Number.isNaN(d.getTime())) return '—';
  // Una fecha sin hora ("2026-11-15") es un día calendario: no se corre por zona horaria.
  return typeof value === 'string' && DATE_ONLY.test(value) ? DATE_UTC.format(d) : DATE.format(d);
}

export function dateTime(value: string | Date | null | undefined): string {
  const d = value ? new Date(value) : null;
  return d && !Number.isNaN(d.getTime()) ? DATE_TIME.format(d) : '—';
}

/** Nombre de archivo seguro para Content-Disposition. */
export function safeFileName(base: string): string {
  const clean = base
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\w.\- ]+/g, '')
    .trim()
    .replace(/\s+/g, '-');
  return clean || 'documento';
}
