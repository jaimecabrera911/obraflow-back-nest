import { z } from 'zod';
import type { ValidationIssue } from '../../common/http/api-error.js';
import { runeLength } from '../shared/validation.js';
import type { SurveyPhotoInput } from './surveys.types.js';

/** Mensaje de Go (DecodeJSON) cuando el tipo JSON no encaja con el campo. */
const INVALID_JSON = 'JSON inválido';

export const SURVEY_AREAS = [
  'Cocina',
  'Baño',
  'Pisos',
  'Fachada',
  'General',
] as const;

export const SURVEY_PHOTO_MAX_BYTES = 2 * 1024 * 1024;

/**
 * Límite del fichero en la subida multipart: 2 MB + 128 KB, como el MaxBytesReader de Go.
 * Por encima de este tamaño multer corta y el filtro responde "La imagen no puede superar 2 MB".
 * Entre 2 MB y este límite, el controlador valida el tamaño con el mismo mensaje y junto al resto de issues.
 */
export const SURVEY_PHOTO_UPLOAD_LIMIT_BYTES =
  SURVEY_PHOTO_MAX_BYTES + 128 * 1024;

const MAX_NOTES_RUNES = 100_000;
const MAX_CAPTION_RUNES = 255;

const AREA_MESSAGE = 'El área debe ser Cocina, Baño, Pisos, Fachada o General';
const CAPTION_MESSAGE =
  'La descripción de la foto no puede superar 255 caracteres';
const NOTES_MESSAGE = 'Las notas del levantamiento superan el límite permitido';
const DATE_FORMAT_MESSAGE = 'La fecha de visita debe tener formato YYYY-MM-DD';
const DATE_VALID_MESSAGE =
  'La fecha de visita debe tener formato YYYY-MM-DD válido';

const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Fecha de calendario válida en YYYY-MM-DD (equivale a time.Parse("2006-01-02") de Go). */
function isValidDateOnly(value: string): boolean {
  if (!DATE_ONLY_RE.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

/**
 * PUT /crm/deals/:dealId/survey. visitDate y notes son Optional de Go:
 * ausente = no tocar, null o "" (tras trim) = NULL.
 */
export const UpsertSurveySchema = z.object(
  {
    visitDate: z
      .string({ error: INVALID_JSON })
      .nullable()
      .optional()
      .transform((value, ctx) => {
        if (value == null) return value;
        const trimmed = value.trim();
        if (trimmed === '') return null;
        // Go compara la longitud en bytes antes de parsear.
        if (Buffer.byteLength(trimmed, 'utf8') !== 10) {
          ctx.addIssue({ code: 'custom', message: DATE_FORMAT_MESSAGE });
          return z.NEVER;
        }
        if (!isValidDateOnly(trimmed)) {
          ctx.addIssue({ code: 'custom', message: DATE_VALID_MESSAGE });
          return z.NEVER;
        }
        return trimmed;
      }),
    notes: z
      .string({ error: INVALID_JSON })
      .nullable()
      .optional()
      .transform((value, ctx) => {
        if (value == null) return value;
        const trimmed = value.trim();
        if (runeLength(trimmed) > MAX_NOTES_RUNES) {
          ctx.addIssue({ code: 'custom', message: NOTES_MESSAGE });
          return z.NEVER;
        }
        return trimmed === '' ? null : trimmed;
      }),
    moveToSiteVisit: z
      .boolean({ error: INVALID_JSON })
      .nullish()
      .transform((value) => value ?? false),
  },
  { error: INVALID_JSON },
);

export type UpsertSurveyBody = z.output<typeof UpsertSurveySchema>;

/** Campos de texto del multipart (area y caption). El orden de keys fija el orden de issues de Go. */
const SurveyPhotoFieldsSchema = z.object({
  area: z
    .string({ error: INVALID_JSON })
    .nullish()
    .transform((value) => (value ?? '').trim())
    .refine((value) => (SURVEY_AREAS as readonly string[]).includes(value), {
      error: AREA_MESSAGE,
    }),
  caption: z
    .string({ error: INVALID_JSON })
    .nullish()
    .transform((value, ctx) => {
      const trimmed = (value ?? '').trim();
      if (trimmed === '') return null;
      if (runeLength(trimmed) > MAX_CAPTION_RUNES) {
        ctx.addIssue({ code: 'custom', message: CAPTION_MESSAGE });
        return z.NEVER;
      }
      return trimmed;
    }),
});

/** Fichero recibido por multer (memoria). */
export interface UploadedPhotoFile {
  buffer: Buffer;
}

export type SurveyPhotoType = 'image/jpeg' | 'image/png' | 'image/webp';

const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

/**
 * Tipo de imagen por contenido, solo para los tres formatos permitidos. Cualquier otra
 * cosa devuelve null y se rechaza igual que el sniffing de http.DetectContentType de Go.
 */
export function detectSurveyPhotoType(data: Buffer): SurveyPhotoType | null {
  if (
    data.length >= 3 &&
    data[0] === 0xff &&
    data[1] === 0xd8 &&
    data[2] === 0xff
  ) {
    return 'image/jpeg';
  }
  if (data.length >= 8 && data.subarray(0, 8).equals(PNG_SIGNATURE)) {
    return 'image/png';
  }
  if (
    data.length >= 12 &&
    data.toString('latin1', 0, 4) === 'RIFF' &&
    data.toString('latin1', 8, 12) === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

const MAX_PHOTO_MESSAGE = 'La imagen no puede superar 2 MB';

/** Issues del fichero en el mismo orden que Go: obligatoria, vacía, tamaño y formato. */
function checkFile(file: UploadedPhotoFile | undefined): {
  issues: ValidationIssue[];
  contentType: SurveyPhotoType | null;
} {
  if (!file) {
    return {
      issues: [{ path: 'file', message: 'La fotografía es obligatoria' }],
      contentType: null,
    };
  }
  const size = file.buffer.length;
  if (size === 0) {
    return {
      issues: [{ path: 'file', message: 'La fotografía está vacía' }],
      contentType: null,
    };
  }
  if (size > SURVEY_PHOTO_MAX_BYTES) {
    return {
      issues: [{ path: 'file', message: MAX_PHOTO_MESSAGE }],
      contentType: null,
    };
  }
  const contentType = detectSurveyPhotoType(file.buffer);
  if (contentType === null) {
    return {
      issues: [
        {
          path: 'file',
          message:
            'Formato de imagen no válido; solo se permite JPEG, PNG o WebP',
        },
      ],
      contentType: null,
    };
  }
  return { issues: [], contentType };
}

export type SurveyPhotoUploadResult =
  | { ok: true; value: SurveyPhotoInput }
  | { ok: false; issues: ValidationIssue[] };

/**
 * Valida una subida de fotografía (campos area y caption + fichero) reuniendo todos los issues
 * como el handler de Go: primero los campos y luego el fichero.
 */
export function validateSurveyPhotoUpload(
  fields: unknown,
  file: UploadedPhotoFile | undefined,
): SurveyPhotoUploadResult {
  const parsed = SurveyPhotoFieldsSchema.safeParse(fields ?? {});
  const issues: ValidationIssue[] = parsed.success
    ? []
    : parsed.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      }));

  const fileCheck = checkFile(file);
  issues.push(...fileCheck.issues);

  if (
    !parsed.success ||
    issues.length > 0 ||
    file === undefined ||
    fileCheck.contentType === null
  ) {
    return { ok: false, issues };
  }
  return {
    ok: true,
    value: {
      area: parsed.data.area,
      caption: parsed.data.caption,
      contentType: fileCheck.contentType,
      data: file.buffer,
    },
  };
}
