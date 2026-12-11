import { PipeTransform } from '@nestjs/common';
import { z } from 'zod';
import { validationError } from '../common/http/api-error.js';
import { parseUuid } from '../common/http/helpers.js';

/** Límite de la foto: 2 MiB, igual que maxDailyLogPhotoBytes de Go. */
export const MAX_DAILY_LOG_PHOTO_BYTES = 2 << 20;

/**
 * Equivalente a httpx.DecodeJSON (no estricto): un error de tipo en el JSON es un único issue
 * `JSON inválido` con path vacío. Campos ausentes o null valen su cero, como en Go.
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

const goString = z
  .string()
  .nullish()
  .transform((v) => v ?? '');
const goInt = z
  .number()
  .int()
  .nullish()
  .transform((v) => v ?? 0);
const goFloat = z
  .number()
  .nullish()
  .transform((v) => v ?? 0);

/** Body de creación y edición (SaveDailyLogInput). Las reglas de negocio van en el servicio. */
export const SaveDailyLogBody = goBody({
  date: goString,
  weather: goString,
  officialsCount: goInt,
  helpersCount: goInt,
  downtimeHours: goFloat,
  downtimeReason: goString,
  notes: goString,
  visibleToClient: z.boolean().nullish(),
  authorName: goString,
  authorRole: goString,
});
export type SaveDailyLogBody = z.output<typeof SaveDailyLogBody>;

export class UuidParamPipe implements PipeTransform<string, string> {
  constructor(private readonly message: string) {}

  transform(value: string): string {
    return parseUuid(value, this.message);
  }
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/** time.Parse("2006-01-02", s) de Go: fecha de calendario exacta, sin hora. */
export function isValidCalendarDate(raw: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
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
  return month >= 1 && month <= 12 && day >= 1 && day <= days[month - 1]!;
}

export const VALID_WEATHER = ['sunny', 'rainy', 'cloudy'] as const;

/** Imagen permitida, detectada por firma (equivale a http.DetectContentType sobre los 512 primeros bytes). */
export function sniffImageMime(
  data: Buffer,
): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (
    data.length >= 3 &&
    data[0] === 0xff &&
    data[1] === 0xd8 &&
    data[2] === 0xff
  )
    return 'image/jpeg';
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (data.length >= png.length && png.every((b, i) => data[i] === b))
    return 'image/png';
  if (
    data.length >= 12 &&
    data.toString('latin1', 0, 4) === 'RIFF' &&
    data.toString('latin1', 8, 12) === 'WEBP'
  )
    return 'image/webp';
  return null;
}

/** Validaciones de la subida en el handler Go: tamaño, vacío y formato, en ese orden. */
export function validatePhotoFile(file: { buffer: Buffer } | undefined): {
  data: Buffer;
  mime: 'image/jpeg' | 'image/png' | 'image/webp';
} {
  if (!file) {
    throw validationError('Datos inválidos', [
      { path: 'file', message: 'La imagen es obligatoria' },
    ]);
  }
  const data = file.buffer;
  if (data.length === 0) {
    throw validationError('Datos inválidos', [
      { path: 'file', message: 'La imagen está vacía' },
    ]);
  }
  if (data.length > MAX_DAILY_LOG_PHOTO_BYTES) {
    throw validationError('Datos inválidos', [
      { path: 'file', message: 'La imagen no puede superar 2 MB' },
    ]);
  }
  const mime = sniffImageMime(data);
  if (!mime) {
    throw validationError('Datos inválidos', [
      { path: 'file', message: 'Formato no válido; solo JPEG, PNG o WebP' },
    ]);
  }
  return { data, mime };
}
