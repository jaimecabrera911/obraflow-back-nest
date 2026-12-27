import { validationError } from '../common/http/api-error.js';
import { parseUuid } from '../common/http/helpers.js';
import type { PatchInput, SaveInput } from './schedule.schemas.js';

export const MAX_DESCRIPTION_LENGTH = 20000;
export const MAX_COMMENT_LENGTH = 2000;
export const MAX_COMMENTS_PER_TASK = 200;

export const VALID_STATUSES: ReadonlySet<string> = new Set([
  'pending',
  'in_progress',
  'completed',
  'delayed',
]);

const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Longitud en code points, como utf8.RuneCountInString de Go. */
function runeCount(value: string): number {
  return [...value].length;
}

/** Equivalente a time.Parse("2006-01-02") de Go: YYYY-MM-DD y fecha real del calendario. */
export function validateDate(value: string, field: string): void {
  const match = DATE_ONLY_RE.exec(value.trim());
  if (match) {
    const [year, month, day] = [
      Number(match[1]),
      Number(match[2]),
      Number(match[3]),
    ];
    const date = new Date(0);
    date.setUTCFullYear(year, month - 1, day);
    if (
      date.getUTCFullYear() === year &&
      date.getUTCMonth() === month - 1 &&
      date.getUTCDate() === day
    ) {
      return;
    }
  }
  throw validationError('Datos inválidos', [
    { path: field, message: 'Debe usar el formato YYYY-MM-DD' },
  ]);
}

/**
 * Valida el UUID del responsable. undefined = omitido, null = limpiar (se conserva null),
 * valor = UUID canónico.
 */
export function normalizeAssignee(
  value: string | null | undefined,
): string | null | undefined {
  if (value === undefined || value === null) return value;
  return parseUuid(value, 'El responsable debe ser un UUID válido');
}

/** Recorta la descripción; una cadena vacía se guarda como null. undefined = omitido. */
export function normalizeDescription(
  value: string | null | undefined,
): string | null | undefined {
  if (value === undefined || value === null) return value;
  const trimmed = value.trim();
  if (runeCount(trimmed) > MAX_DESCRIPTION_LENGTH) {
    throw validationError('Datos inválidos', [
      {
        path: 'description',
        message: `Máximo ${MAX_DESCRIPTION_LENGTH} caracteres`,
      },
    ]);
  }
  return trimmed === '' ? null : trimmed;
}

export function validateCommentBody(raw: string): string {
  const body = raw.trim();
  if (body === '') {
    throw validationError('Datos inválidos', [
      { path: 'body', message: 'El comentario es obligatorio' },
    ]);
  }
  if (runeCount(body) > MAX_COMMENT_LENGTH) {
    throw validationError('Datos inválidos', [
      { path: 'body', message: `Máximo ${MAX_COMMENT_LENGTH} caracteres` },
    ]);
  }
  return body;
}

/**
 * Reglas de una tarea completa (alta). Espera título, fechas, estado y progreso ya recortados.
 * El orden de comprobación es el del Go: sólo sale el primer error.
 */
export function validateFullInput(
  input: Pick<
    SaveInput,
    'title' | 'startDate' | 'endDate' | 'progressPct' | 'status'
  >,
): void {
  if (input.title.trim() === '') {
    throw validationError('Datos inválidos', [
      { path: 'title', message: 'El título es obligatorio' },
    ]);
  }
  validateDate(input.startDate, 'startDate');
  validateDate(input.endDate, 'endDate');
  if (input.startDate > input.endDate) {
    throw validationError('Datos inválidos', [
      {
        path: 'endDate',
        message: 'La fecha final debe ser mayor o igual a la inicial',
      },
    ]);
  }
  if (input.progressPct < 0 || input.progressPct > 100) {
    throw validationError('Datos inválidos', [
      { path: 'progressPct', message: 'Debe estar entre 0 y 100' },
    ]);
  }
  if (!VALID_STATUSES.has(input.status)) {
    throw validationError('Datos inválidos', [
      { path: 'status', message: 'Estado no válido' },
    ]);
  }
}

/** Comprueba si el PATCH trae al menos un campo (chapterName cuenta, como en Go). */
export function hasAnyPatchField(input: PatchInput): boolean {
  return (
    input.title !== undefined ||
    input.chapterName !== undefined ||
    input.startDate !== undefined ||
    input.endDate !== undefined ||
    input.progressPct !== undefined ||
    input.status !== undefined ||
    input.assigneeId !== undefined ||
    input.description !== undefined
  );
}

/** El estado sigue al avance; una tarea marcada como retrasada lo conserva mientras no llegue al 100%. */
export function statusForProgress(progressPct: number, current: string): string {
  if (progressPct >= 100) return 'completed';
  if (current === 'delayed') return 'delayed';
  return progressPct <= 0 ? 'pending' : 'in_progress';
}
