import type { PipeTransform } from '@nestjs/common';
import { z } from 'zod';
import { validationError } from '../common/http/api-error.js';
import { parseUuid } from '../common/http/helpers.js';
import { ZodValidationPipe } from '../common/validation/zod-validation.pipe.js';

export const BUDGET_ID_MESSAGE =
  'El ID del presupuesto debe ser un UUID válido';
export const BUDGET_DEAL_ID_MESSAGE = 'El ID del trato debe ser un UUID válido';

type GoJsonType = 'string' | 'int' | 'number' | 'any';

/**
 * Equivalente a que json.Unmarshal de Go falle por tipo: un campo con tipo incorrecto
 * responde 400 "JSON inválido" con path "" (como httpx.DecodeJSON). Va antes de ZodValidationPipe.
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
  if (type === 'number')
    return typeof value === 'number' && Number.isFinite(value);
  return typeof value === 'number' && Number.isInteger(value);
}

/** Parsea el path param :id (httpx.ParseUUID). Error 400 con path "id". */
export class UuidParamPipe implements PipeTransform<unknown, string> {
  constructor(private readonly message: string) {}

  transform(value: unknown): string {
    return parseUuid(String(value ?? ''), this.message);
  }
}

const BUDGET_BODY_TYPES = {
  id: 'string',
  leadId: 'string',
  clientName: 'string',
  title: 'string',
  version: 'int',
  status: 'string',
  taxScheme: 'string',
  adminPercentage: 'number',
  contingencyPercentage: 'number',
  utilityPercentage: 'number',
  vatPercentage: 'number',
  sellerCommissionPercentage: 'number',
  sellerName: 'string',
  chapters: 'any',
  paymentAgreements: 'any',
  signature: 'any',
} as const satisfies Record<string, GoJsonType>;

const STATUSES = new Set(['draft', 'sent', 'approved', 'frozen']);
const TAX_SCHEMES = new Set(['aiu', 'iva', 'exempt']);

const clean = (value: string | null | undefined): string =>
  (value ?? '').trim();
const runeLength = (text: string): number => [...text].length;

function uuidOrNull(raw: string): string | null {
  try {
    return parseUuid(raw, '');
  } catch {
    return null;
  }
}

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

/** Porcentaje opcional: ausente/null = valor por defecto; fuera de 0..100 = issue. */
function percentField(fallback: number) {
  return z
    .number()
    .nullish()
    .refine(
      (value) =>
        value === null || value === undefined || (value >= 0 && value <= 100),
      'El porcentaje debe estar entre 0 y 100',
    )
    .transform((value) => value ?? fallback);
}

export interface SaveBudgetInput {
  id: string | null;
  dealId: string | null;
  leadRef: string;
  clientName: string;
  title: string;
  version: number;
  status: string;
  taxScheme: string;
  adminPercentage: number;
  contingencyPercentage: number;
  utilityPercentage: number;
  vatPercentage: number;
  sellerCommissionPercentage: number;
  sellerName: string | null;
  chapters: unknown[];
  paymentAgreements: unknown[];
  signature: Record<string, unknown> | null;
}

interface BudgetBodyParsed {
  id?: string | null;
  leadId: string;
  clientName: string;
  title: string;
  version: number | null | undefined;
  status: string;
  taxScheme: string;
  adminPercentage: number;
  contingencyPercentage: number;
  utilityPercentage: number;
  vatPercentage: number;
  sellerCommissionPercentage: number;
  sellerName: string | null;
  chapters: unknown[];
  paymentAgreements: unknown[];
  signature: Record<string, unknown> | null;
}

function buildBudgetInput(body: BudgetBodyParsed): SaveBudgetInput {
  return {
    id: body.id ?? null,
    dealId: body.leadId ? uuidOrNull(body.leadId) : null,
    leadRef: body.leadId,
    clientName: body.clientName,
    title: body.title,
    version: body.version == null || body.version <= 0 ? 1 : body.version,
    status: body.status,
    taxScheme: body.taxScheme,
    adminPercentage: body.adminPercentage,
    contingencyPercentage: body.contingencyPercentage,
    utilityPercentage: body.utilityPercentage,
    vatPercentage: body.vatPercentage,
    sellerCommissionPercentage: body.sellerCommissionPercentage,
    sellerName: body.sellerName,
    chapters: body.chapters,
    paymentAgreements: body.paymentAgreements,
    signature: body.signature,
  };
}

/** Body de POST (id opcional) y PUT (el id se ignora, como en Go). Mismo orden de issues que Go. */
function budgetBodySchema(allowId: boolean) {
  return z
    .object({
      ...(allowId ? { id: optionalUuidField(BUDGET_ID_MESSAGE) } : {}),
      leadId: z
        .string()
        .nullish()
        .transform((value) => clean(value)),
      title: textField(2, 200, 'El título debe tener entre 2 y 200 caracteres'),
      clientName: textField(
        2,
        150,
        'El nombre del cliente debe tener entre 2 y 150 caracteres',
      ),
      version: z.number().nullish(),
      status: z
        .string()
        .nullish()
        .refine(
          (value) => clean(value) === '' || STATUSES.has(clean(value)),
          'Estado inválido; use draft, sent, approved o frozen',
        )
        .transform((value) => clean(value) || 'draft'),
      taxScheme: z
        .string()
        .nullish()
        .refine(
          (value) => clean(value) === '' || TAX_SCHEMES.has(clean(value)),
          'Esquema tributario inválido; use aiu, iva o exempt',
        )
        .transform((value) => clean(value) || 'aiu'),
      adminPercentage: percentField(10),
      contingencyPercentage: percentField(5),
      utilityPercentage: percentField(5),
      vatPercentage: percentField(19),
      sellerCommissionPercentage: percentField(3),
      sellerName: z
        .string()
        .nullish()
        .refine(
          (value) => runeLength(clean(value)) <= 120,
          'El nombre del asesor no puede superar 120 caracteres',
        )
        .transform((value) => {
          const text = clean(value);
          return text === '' ? null : text;
        }),
      chapters: z
        .unknown()
        .optional()
        .refine(
          (value) =>
            value === undefined || value === null || Array.isArray(value),
          'chapters debe ser un arreglo JSON válido',
        )
        .transform((value) => (Array.isArray(value) ? value : [])),
      paymentAgreements: z
        .unknown()
        .optional()
        .refine(
          (value) =>
            value === undefined || value === null || Array.isArray(value),
          'paymentAgreements debe ser un arreglo JSON válido',
        )
        .transform((value) => (Array.isArray(value) ? value : [])),
      signature: z
        .unknown()
        .optional()
        .refine(
          (value) =>
            value === undefined ||
            value === null ||
            (typeof value === 'object' && !Array.isArray(value)),
          'signature debe ser un objeto JSON válido',
        )
        .transform((value) =>
          value === undefined || value === null
            ? null
            : (value as Record<string, unknown>),
        ),
    })
    .transform((body) => buildBudgetInput(body as BudgetBodyParsed));
}

export const BudgetCreateBody = budgetBodySchema(true);
export const BudgetUpdateBody = budgetBodySchema(false);

export const BudgetCreatePipes = [
  new GoJsonTypesPipe(BUDGET_BODY_TYPES),
  new ZodValidationPipe(BudgetCreateBody),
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

export const BudgetUpdatePipes = [
  new GoJsonTypesPipe(BUDGET_BODY_TYPES),
  new ZodValidationPipe(BudgetUpdateBody),
] as const;

/** Query de GET /budgets: dealId y search (máx. 100 runas). Mismo orden que Go. */
export const ListBudgetsQuery = z.object({
  dealId: z
    .string()
    .optional()
    .refine(
      (value) => !value || uuidOrNull(value) !== null,
      BUDGET_DEAL_ID_MESSAGE,
    )
    .transform((value) => (value ? (uuidOrNull(value) ?? '') : '')),
  search: textField(0, 100, 'La búsqueda no puede superar 100 caracteres'),
});

export type ListBudgetsQueryInput = z.output<typeof ListBudgetsQuery>;
