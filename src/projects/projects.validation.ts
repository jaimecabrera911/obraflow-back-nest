import { PipeTransform } from '@nestjs/common';
import { z } from 'zod';
import { parseUuid } from '../common/http/helpers.js';

/**
 * Equivalente a httpx.DecodeJSON (no estricto). Como en Go, cualquier error de tipo en el JSON
 * se reporta como un único issue `JSON inválido` con path vacío, y los campos ausentes o `null`
 * valen su cero (en Go, `null` en un campo no-puntero no falla). Las reglas de negocio van en el servicio.
 */
function goBody<T extends z.ZodRawShape>(shape: T) {
  const object = z.object(shape);
  return z.unknown().transform((value, ctx) => {
    const parsed = object.safeParse(value);
    if (parsed.success) return parsed.data;
    ctx.addIssue({ code: 'custom', message: 'JSON inválido', path: [] });
    return z.NEVER;
  });
}

/** string no-puntero de Go: ausente o null = "". */
const goString = z
  .string()
  .nullish()
  .transform((v) => v ?? '');
/** *string de Go: ausente o null = null. */
const optString = z.string().nullish();
/** *int64 de Go. */
const optInt = z.number().int().nullish();

export const CreateDirectProjectBody = goBody({
  name: goString,
  address: goString,
  clientName: goString,
  dealId: optString,
  budgetId: optString,
  code: optString,
  status: optString,
  currency: optString,
  initialBudget: optInt,
  clientPhone: goString,
  department: goString,
  city: goString,
  projectType: goString,
  assignedUserId: optString,
  estimatedEndDate: optString,
  notes: goString,
  initialSpaces: z.array(z.string()).nullish(),
});
export type CreateDirectProjectBody = z.output<typeof CreateDirectProjectBody>;

export const UpdateProjectBody = z
  .object({
    clientId: z.string().uuid().nullable().optional(),
    name: z.string().trim().min(2).max(150).optional(),
    address: z.string().trim().max(300).optional(),
    clientName: z.string().trim().max(150).optional(),
    clientPhone: z.string().trim().max(40).optional(),
    department: z.string().trim().max(100).optional(),
    city: z.string().trim().max(100).optional(),
    projectType: z.string().trim().max(100).optional(),
    assignedUserId: z.string().uuid().nullable().optional(),
    // Solo por compatibilidad: repetir el estado actual se ignora; cambiarlo va por POST :id/status.
    status: z.string().optional(),
    initialBudget: z.number().int().min(0).optional(),
    estimatedEndDate: z.string().nullable().optional(),
    notes: z.string().trim().max(2000).optional(),
  })
  .strict();
export type UpdateProjectBody = z.output<typeof UpdateProjectBody>;

/** Body de `POST /crm/deals/:id/convert-to-project`. Las fechas son httpx.Optional[string] (ausente, null o texto). */
export const ConvertDealBody = goBody({
  projectCode: goString,
  projectName: optString,
  startDate: optString,
  estimatedEndDate: optString,
});
export type ConvertDealBody = z.output<typeof ConvertDealBody>;

/** Valida el UUID de un parámetro de ruta. Va antes que el @Body en la firma: Nest ejecuta los pipes en ese orden. */
export class UuidParamPipe implements PipeTransform<string, string> {
  constructor(private readonly message: string) {}

  transform(value: string): string {
    return parseUuid(value, this.message);
  }
}

const RFC3339_NANO =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year: number, month: number): number {
  const days = [
    31,
    isLeapYear(year) ? 29 : 28,
    31,
    30,
    31,
    30,
    31,
    31,
    30,
    31,
    30,
    31,
  ];
  return days[month - 1] ?? 0;
}

/**
 * Equivalente a time.Parse(time.RFC3339Nano, s) de Go tras TrimSpace: exige zona (Z o ±hh:mm),
 * valida rangos y devuelve el instante. Devuelve null si no es válido.
 */
export function parseRfc3339(raw: string): Date | null {
  const match = RFC3339_NANO.exec(raw.trim());
  if (!match) return null;
  const [, y, mo, d, h, mi, s, frac, zone] = match;
  const year = Number(y);
  const month = Number(mo);
  const day = Number(d);
  const hour = Number(h);
  const minute = Number(mi);
  const second = Number(s);
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month))
    return null;
  if (hour > 23 || minute > 59 || second > 59) return null;

  let offsetMinutes = 0;
  if (zone !== 'Z') {
    const sign = zone[0] === '-' ? -1 : 1;
    const oh = Number(zone.slice(1, 3));
    const om = Number(zone.slice(4, 6));
    if (oh > 23 || om > 59) return null;
    offsetMinutes = sign * (oh * 60 + om);
  }
  const ms = frac ? Math.floor(Number(`0.${frac.slice(1)}`) * 1000) : 0;

  // setUTCFullYear evita el mapeo de años 0-99 de Date.UTC.
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(hour, minute, second, ms);
  return new Date(date.getTime() - offsetMinutes * 60_000);
}

/** utf8.RuneCountInString de Go: cuenta code points, no unidades UTF-16. */
export function runeCount(text: string): number {
  return [...text].length;
}
