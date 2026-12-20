import { randomUUID } from 'node:crypto';
import type { PipeTransform } from '@nestjs/common';
import { z } from 'zod';
import { validationError } from '../common/http/api-error.js';
import { isoUtc, parseUuid } from '../common/http/helpers.js';
import { ZodValidationPipe } from '../common/validation/zod-validation.pipe.js';

export const DESIGN_ID_MESSAGE = 'El ID del diseño debe ser un UUID válido';
export const PHOTO_ID_MESSAGE = 'El ID de la imagen debe ser un UUID válido';
const DEAL_ID_MESSAGE = 'El ID del trato debe ser un UUID válido';

export type GoJsonType = 'string' | 'int' | 'any';

/**
 * Equivalente a que json.Unmarshal de Go falle por tipo: un campo con tipo incorrecto
 * responde 400 "JSON inválido" con path "" (como httpx.DecodeJSON). Va antes de ZodValidationPipe
 * para que el mensaje sea el de Go y no el de zod.
 */
export class GoJsonTypesPipe implements PipeTransform<unknown, unknown> {
  constructor(private readonly types: Record<string, GoJsonType>) {}

  transform(value: unknown): unknown {
    // null/undefined los resuelve ZodValidationPipe ("Cuerpo JSON requerido").
    if (value === undefined || value === null) return value;
    const body = value as Record<string, unknown>;
    const ok =
      typeof value === 'object' &&
      !Array.isArray(value) &&
      Object.entries(this.types).every(([key, type]) =>
        matchesGoType(body[key], type),
      );
    if (!ok) {
      throw validationError('Datos inválidos', [
        { path: '', message: 'JSON inválido' },
      ]);
    }
    return value;
  }
}

function matchesGoType(value: unknown, type: GoJsonType): boolean {
  if (value === undefined || value === null || type === 'any') return true;
  if (type === 'string') return typeof value === 'string';
  return typeof value === 'number' && Number.isInteger(value);
}

/** Parsea un path param UUID (httpx.ParseUUID). Error 400 con path "id". */
export class UuidParamPipe implements PipeTransform<unknown, string> {
  constructor(private readonly message: string) {}

  transform(value: unknown): string {
    return parseUuid(String(value ?? ''), this.message);
  }
}

const DESIGN_BODY_TYPES = {
  id: 'string',
  leadId: 'string',
  projectId: 'string',
  projectName: 'string',
  clientName: 'string',
  clientPhone: 'string',
  clientAddress: 'string',
  activeVersionId: 'string',
  versions: 'any',
} as const satisfies Record<string, GoJsonType>;

const clean = (value: string | null | undefined): string =>
  (value ?? '').trim();
const runeLength = (text: string): number => [...text].length;

/** UUID canónico o null (uuid.Parse de Go). */
function uuidOrNull(raw: string): string | null {
  try {
    return parseUuid(raw, '');
  } catch {
    return null;
  }
}

/** Texto recortado con longitud en runas (utf8.RuneCountInString). */
function textField(min: number, max: number, message: string) {
  return z
    .string()
    .nullish()
    .refine((value) => {
      const n = runeLength(clean(value));
      return n >= min && n <= max;
    }, message)
    .transform((value) => clean(value));
}

/** UUID opcional en el body: vacío = ausente; inválido = issue. */
function optionalUuidField(message: string) {
  return z
    .string()
    .nullish()
    .refine((value) => {
      const text = clean(value);
      return text === '' || uuidOrNull(text) !== null;
    }, message)
    .transform((value) => {
      const text = clean(value);
      return text === '' ? null : uuidOrNull(text);
    });
}

export interface SaveDesignInput {
  id: string | null;
  dealId: string | null;
  projectId: string | null;
  leadRef: string;
  projectName: string;
  clientName: string;
  clientPhone: string;
  clientAddress: string;
  activeVersionId: string;
  versions: unknown[];
}

interface DesignBodyParsed {
  id?: string | null;
  leadId: string;
  projectId?: string | null;
  projectName: string;
  clientName: string;
  clientPhone: string;
  clientAddress: string;
  activeVersionId: string;
  versions: unknown[];
}

/** Equivale a la parte final de parseSaveDesignPayload: deal, versión por defecto e ID de versión. */
function buildDesignInput(body: DesignBodyParsed): SaveDesignInput {
  let activeVersionId = body.activeVersionId;
  let versions = body.versions;
  if (activeVersionId === '') {
    activeVersionId = `ver_${randomUUID().slice(0, 8)}_v1`;
    if (versions.length === 0) {
      const now = isoUtc(new Date());
      versions = [
        {
          id: activeVersionId,
          versionNumber: 1,
          status: 'draft',
          spaces: [],
          changeLog: 'Creación inicial del proyecto de diseño.',
          createdAt: now,
          updatedAt: now,
        },
      ];
    }
  }
  return {
    id: body.id ?? null,
    dealId: body.leadId ? uuidOrNull(body.leadId) : null,
    projectId: body.projectId ?? null,
    leadRef: body.leadId,
    projectName: body.projectName,
    clientName: body.clientName,
    clientPhone: body.clientPhone,
    clientAddress: body.clientAddress,
    activeVersionId,
    versions,
  };
}

/** Body de POST (con id opcional) y de PUT (el id se ignora, como en Go). Mismo orden de issues que Go. */
function designBodySchema(allowId: boolean) {
  return z
    .object({
      ...(allowId ? { id: optionalUuidField(DESIGN_ID_MESSAGE) } : {}),
      leadId: z
        .string()
        .nullish()
        .transform((value) => clean(value)),
      projectId: optionalUuidField(
        'El ID del proyecto debe ser un UUID válido',
      ),
      projectName: textField(
        2,
        180,
        'El nombre del proyecto debe tener entre 2 y 180 caracteres',
      ),
      clientName: textField(
        2,
        150,
        'El nombre del cliente debe tener entre 2 y 150 caracteres',
      ),
      clientPhone: textField(
        0,
        40,
        'El teléfono no puede superar 40 caracteres',
      ),
      clientAddress: textField(
        0,
        255,
        'La dirección no puede superar 255 caracteres',
      ),
      activeVersionId: z
        .string()
        .nullish()
        .transform((value) => clean(value)),
      versions: z
        .unknown()
        .optional()
        .refine(
          (value) =>
            value === undefined || value === null || Array.isArray(value),
          'versions debe ser un arreglo JSON válido',
        )
        .transform((value) => (Array.isArray(value) ? value : [])),
    })
    .transform((body) => buildDesignInput(body as DesignBodyParsed));
}

export const DesignCreateBody = designBodySchema(true);
export const DesignUpdateBody = designBodySchema(false);

/** Pipes del body de crear y editar: primero los tipos de Go, luego zod. */
export const DesignCreatePipes = [
  new GoJsonTypesPipe(DESIGN_BODY_TYPES),
  new ZodValidationPipe(DesignCreateBody),
] as const;
/**
 * Aplica los pipes en orden. En PUT se usa para validar el id antes que el body (orden de Go),
 * porque los pipes de parámetros y de body de Nest no tienen un orden garantizado entre sí.
 */
export function applyPipes<T>(
  pipes: readonly { transform(value: unknown): unknown }[],
  value: unknown,
): T {
  return pipes.reduce<unknown>((v, pipe) => pipe.transform(v), value) as T;
}

export const DesignUpdatePipes = [
  new GoJsonTypesPipe(DESIGN_BODY_TYPES),
  new ZodValidationPipe(DesignUpdateBody),
] as const;

/** Query de GET /designs: dealId (UUID opcional) y search (máx. 100 runas). Mismo orden que Go. */
export const ListDesignsQuery = z.object({
  dealId: z
    .string()
    .optional()
    .refine((value) => !value || uuidOrNull(value) !== null, DEAL_ID_MESSAGE)
    .transform((value) => (value ? (uuidOrNull(value) ?? '') : '')),
  projectId: z
    .string()
    .optional()
    .refine(
      (value) => !value || uuidOrNull(value) !== null,
      'El ID del proyecto debe ser un UUID válido',
    )
    .transform((value) => (value ? (uuidOrNull(value) ?? '') : ''))
    .optional(),
  search: textField(0, 100, 'La búsqueda no puede superar 100 caracteres'),
});

export type ListDesignsQueryInput = z.output<typeof ListDesignsQuery>;
