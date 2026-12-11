import type { PipeTransform } from '@nestjs/common';
import { parseUuid } from '../../common/http/helpers.js';

/** Longitud en runas (equivale a utf8.RuneCountInString de Go, no a la longitud en UTF-16). */
export function runeLength(text: string): number {
  return [...text].length;
}

/** UUID canónico o null. Reutiliza parseUuid del core (mismas formas que uuid.Parse de Go). */
export function uuidOrNull(raw: string): string | null {
  try {
    return parseUuid(raw, '');
  } catch {
    return null;
  }
}

/** Parámetro de ruta UUID. Lanza 400 VALIDATION_ERROR con path "id" y el mensaje indicado. */
export class UuidParamPipe implements PipeTransform<string, string> {
  constructor(private readonly message: string) {}

  transform(value: string): string {
    return parseUuid(value, this.message);
  }
}

const RFC3339_NANO_RE =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * Equivale a time.Parse(time.RFC3339Nano, strings.TrimSpace(s)) de Go, normalizado a UTC.
 * Devuelve "YYYY-MM-DDTHH:mm:ss[.ffffff]Z" (fracción truncada a microsegundos) o null.
 * La zona es obligatoria y la "T" y la "Z" van en mayúscula, como en Go.
 */
export function parseIsoUtc(raw: string): string | null {
  const m = RFC3339_NANO_RE.exec(raw.trim());
  if (!m) return null;
  const [, y, mo, d, h, mi, s, frac, zone] = m;
  const year = Number(y);
  const month = Number(mo);
  const day = Number(d);
  const hour = Number(h);
  const minute = Number(mi);
  const second = Number(s);
  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > daysInMonth(year, month) ||
    hour > 23 ||
    minute > 59 ||
    second > 59
  ) {
    return null;
  }
  let offsetMinutes = 0;
  if (zone !== 'Z') {
    const oh = Number(zone.slice(1, 3));
    const om = Number(zone.slice(4, 6));
    if (oh > 23 || om > 59) return null;
    offsetMinutes = (zone[0] === '-' ? -1 : 1) * (oh * 60 + om);
  }
  const epochMs =
    Date.UTC(year, month - 1, day, hour, minute, second) -
    offsetMinutes * 60_000;
  const base = new Date(epochMs).toISOString().slice(0, 19);
  const digits = frac ? frac.slice(1, 7) : '';
  return `${base}${digits ? `.${digits}` : ''}Z`;
}
