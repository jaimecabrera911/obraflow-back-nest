import type { PipeTransform } from '@nestjs/common';
import { z } from 'zod';
import { validationError } from '../../common/http/api-error.js';
import { parseUuid } from '../../common/http/helpers.js';
import { limitQuery, pageQuery, queryText } from '../shared/pagination.js';
import { parseIsoUtc } from '../shared/validation.js';
import { DEAL_STAGES, type DealStage } from './deals.types.js';

/** Mensajes literales del Go (internal/crm/deals.go). */
export const DEAL_MESSAGES = {
  clientId: 'El ID del cliente debe ser un UUID válido',
  branchId: 'El ID de la sucursal debe ser un UUID válido',
  assignedUserId: 'El ID del responsable debe ser un UUID válido',
  dealId: 'El ID del trato debe ser un UUID válido',
  title: 'El título debe tener entre 2 y 150 caracteres',
  stage: 'La etapa no es válida',
  currency: 'La moneda debe ser un código ISO de 3 letras',
  estimatedValue: 'El valor estimado no puede ser negativo',
  expectedCloseDate: 'La fecha de cierre debe ser ISO 8601 UTC',
  notes: 'Las notas no pueden superar 10000 caracteres',
  lostReason: 'El motivo de pérdida debe tener entre 5 y 500 caracteres',
  search: 'El término de búsqueda no puede superar 100 caracteres',
  sort: 'El campo de orden no es válido',
  order: "El orden debe ser 'asc' o 'desc'",
  emptyUpdate: 'Debe enviar al menos un campo para actualizar',
  json: 'JSON inválido',
} as const;

const CURRENCY_RE = /^[A-Za-z]{3}$/;
const SORT_FIELDS = ['createdAt', 'estimatedValue', 'expectedCloseDate'];

export function isValidDealStage(value: string): value is DealStage {
  return (DEAL_STAGES as readonly string[]).includes(value);
}

/** Longitud en code points, como utf8.RuneCountInString de Go. */
const runeLength = (s: string): number => [...s].length;

/** UUID canónico o null. Reutiliza parseUuid del core (mismas formas que uuid.Parse de Go). */
function uuidOrNull(raw: string): string | null {
  try {
    return parseUuid(raw, '');
  } catch {
    return null;
  }
}

/** Campo UUID obligatorio: devuelve la forma canónica o emite el issue con `message`. */
const uuidField = (message: string) =>
  z.string({ error: message }).transform((raw, ctx) => {
    const id = uuidOrNull(raw);
    if (id === null) {
      ctx.addIssue({ code: 'custom', message });
      return z.NEVER;
    }
    return id;
  });

/** Texto con trim y límites en code points (validateOptText / title / lostReason de Go). */
const trimmedText = (message: string, min: number, max: number) =>
  z
    .string({ error: message })
    .transform((s) => s.trim())
    .refine(
      (s) => {
        const n = runeLength(s);
        return n >= min && n <= max;
      },
      { error: message },
    );

/** `*T` de Go en JSON: null o ausente = no enviado. */
const optionalPlain = <T extends z.ZodType>(schema: T) =>
  schema.nullish().transform((v) => v ?? undefined);

const stageField = z
  .string({ error: DEAL_MESSAGES.stage })
  .refine(isValidDealStage, { error: DEAL_MESSAGES.stage });

const currencyField = z
  .string({ error: DEAL_MESSAGES.currency })
  .transform((s) => s.trim().toUpperCase())
  .refine((s) => CURRENCY_RE.test(s), { error: DEAL_MESSAGES.currency });

const estimatedValueField = z
  .number({ error: DEAL_MESSAGES.estimatedValue })
  .refine((v) => v >= 0, { error: DEAL_MESSAGES.estimatedValue });


/** Optional[string] de Go para fecha: null = limpiar, ausente = no tocar. */
const expectedCloseDateField = z
  .string({ error: DEAL_MESSAGES.expectedCloseDate })
  .transform((raw, ctx) => {
    const utc = parseIsoUtc(raw);
    if (utc === null) {
      ctx.addIssue({
        code: 'custom',
        message: DEAL_MESSAGES.expectedCloseDate,
      });
      return z.NEVER;
    }
    return utc;
  })
  .nullable()
  .optional();

/** Cuerpo de POST /crm/deals (orden de issues = orden de validación de createDeal en Go). */
export const CreateDealBodySchema = z.object({
  clientId: uuidField(DEAL_MESSAGES.clientId),
  branchId: optionalPlain(uuidField(DEAL_MESSAGES.branchId)),
  title: trimmedText(DEAL_MESSAGES.title, 2, 150),
  stage: optionalPlain(stageField),
  currency: optionalPlain(currencyField),
  estimatedValue: optionalPlain(estimatedValueField),
  expectedCloseDate: expectedCloseDateField,
  assignedUserId: uuidField(DEAL_MESSAGES.assignedUserId).nullable().optional(),
  notes: trimmedText(DEAL_MESSAGES.notes, 0, 10000).nullable().optional(),
  lostReason: optionalPlain(trimmedText(DEAL_MESSAGES.lostReason, 5, 500)),
});
export type CreateDealBody = z.infer<typeof CreateDealBodySchema>;

/**
 * Cuerpo de PATCH /crm/deals/:id. Los `*T` de Go se leen como "ausente = no tocar";
 * los Optional[T] aceptan null para poner NULL. Sin ningún campo presente: 400.
 */
export const UpdateDealBodySchema = z
  .object({
    clientId: optionalPlain(uuidField(DEAL_MESSAGES.clientId)),
    branchId: optionalPlain(uuidField(DEAL_MESSAGES.branchId)),
    title: optionalPlain(trimmedText(DEAL_MESSAGES.title, 2, 150)),
    stage: optionalPlain(stageField),
    currency: optionalPlain(currencyField),
    estimatedValue: optionalPlain(estimatedValueField),
    expectedCloseDate: expectedCloseDateField,
    assignedUserId: uuidField(DEAL_MESSAGES.assignedUserId)
      .nullable()
      .optional(),
    notes: trimmedText(DEAL_MESSAGES.notes, 0, 10000).nullable().optional(),
    lostReason: optionalPlain(trimmedText(DEAL_MESSAGES.lostReason, 5, 500)),
  })
  .refine((body) => Object.values(body).some((v) => v !== undefined), {
    error: DEAL_MESSAGES.emptyUpdate,
  });
export type UpdateDealBody = z.infer<typeof UpdateDealBodySchema>;

/** Cuerpo de POST /crm/deals/:id/stage. `stage` es string no nullable en Go: null cuenta como inválida. */
export const MoveStageBodySchema = z.object({
  stage: stageField,
  lostReason: optionalPlain(trimmedText(DEAL_MESSAGES.lostReason, 5, 500)),
});
export type MoveStageBody = z.infer<typeof MoveStageBodySchema>;

/** Query de listado (orden de issues = orden de listDeals en Go). */
const optionalUuidQuery = (message: string) =>
  z.preprocess(queryText, uuidField(message).optional());

export const ListDealsQuerySchema = z.object({
  branchId: optionalUuidQuery(DEAL_MESSAGES.branchId),
  clientId: optionalUuidQuery(DEAL_MESSAGES.clientId),
  assignedUserId: optionalUuidQuery(DEAL_MESSAGES.assignedUserId),
  stage: z.preprocess(queryText, stageField.optional()),
  search: z
    .preprocess(queryText, trimmedText(DEAL_MESSAGES.search, 0, 100).optional())
    .transform((v) => v ?? ''),
  sort: z
    .preprocess(
      queryText,
      z
        .string({ error: DEAL_MESSAGES.sort })
        .refine((s) => SORT_FIELDS.includes(s), { error: DEAL_MESSAGES.sort })
        .optional(),
    )
    .transform((v) => v ?? 'createdAt'),
  order: z
    .preprocess(
      queryText,
      z
        .string({ error: DEAL_MESSAGES.order })
        .refine((s) => s === 'asc' || s === 'desc', {
          error: DEAL_MESSAGES.order,
        })
        .optional(),
    )
    .transform((v) => v ?? 'desc'),
  page: pageQuery,
  limit: limitQuery,
});
export type ListDealsQuery = z.infer<typeof ListDealsQuerySchema>;

export const KanbanQuerySchema = z.object({
  branchId: optionalUuidQuery(DEAL_MESSAGES.branchId),
});
export type KanbanQuery = z.infer<typeof KanbanQuerySchema>;

/** Tipos JSON que Go decodifica en cada cuerpo. */
export type JsonKind = 'string' | 'integer';

export const CREATE_DEAL_JSON_TYPES: Record<string, JsonKind> = {
  clientId: 'string',
  branchId: 'string',
  title: 'string',
  stage: 'string',
  currency: 'string',
  estimatedValue: 'integer',
  expectedCloseDate: 'string',
  assignedUserId: 'string',
  notes: 'string',
  lostReason: 'string',
};

export const UPDATE_DEAL_JSON_TYPES: Record<string, JsonKind> =
  CREATE_DEAL_JSON_TYPES;

export const MOVE_STAGE_JSON_TYPES: Record<string, JsonKind> = {
  stage: 'string',
  lostReason: 'string',
};

/**
 * Equivale a json.Unmarshal de Go sobre un struct tipado: si un campo tiene un tipo incorrecto,
 * Go falla con "JSON inválido" en path "" y no valida nada más. Va antes del esquema zod.
 * Cuerpo vacío (undefined/null) lo gestiona ZodValidationPipe con "Cuerpo JSON requerido".
 */
export class JsonBodyTypesPipe implements PipeTransform {
  constructor(private readonly kinds: Record<string, JsonKind>) {}

  transform(value: unknown): unknown {
    if (value === undefined || value === null) return value;
    if (!this.matches(value)) {
      throw validationError('Datos inválidos', [
        { path: '', message: DEAL_MESSAGES.json },
      ]);
    }
    return value;
  }

  private matches(value: unknown): boolean {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      return false;
    }
    const record = value as Record<string, unknown>;
    return Object.entries(this.kinds).every(([key, kind]) => {
      const v = record[key];
      if (v === undefined || v === null) return true;
      return kind === 'string'
        ? typeof v === 'string'
        : typeof v === 'number' && Number.isInteger(v);
    });
  }
}
