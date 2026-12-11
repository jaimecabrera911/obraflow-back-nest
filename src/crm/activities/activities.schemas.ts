import { z } from 'zod';
import { uuidOrNull, parseIsoUtc, runeLength } from '../shared/validation.js';
import { limitQuery, pageQuery, queryText } from '../shared/pagination.js';
import {
  ACTIVITY_TYPES,
  requiresScheduledAt,
  type CreateActivityInput,
} from './activities.types.js';

/** Mensajes literales del Go (internal/crm/activities.go). */
export const ACTIVITY_MESSAGES = {
  dealId: 'El ID del trato debe ser un UUID válido',
  clientId: 'El ID del cliente debe ser un UUID válido',
  userId: 'El ID del usuario debe ser un UUID válido',
  id: 'El ID de la actividad debe ser un UUID válido',
  type: 'El tipo de actividad no es válido',
  title: 'El título debe tener entre 2 y 120 caracteres',
  description: 'La descripción no puede superar 5000 caracteres',
  scheduledAt: 'La fecha programada debe ser ISO 8601 UTC',
  scheduledAtRequired:
    'La fecha programada es obligatoria para llamadas, reuniones y visitas',
  link: 'La actividad debe vincularse a un cliente o a un trato',
  resultNotes: 'Las notas de resultado no pueden superar 2000 caracteres',
  status: "El estado debe ser 'pending' o 'completed'",
  /** Tipo JSON incorrecto. Go responde JSON inválido sin path; aquí queda con el path del campo. */
  json: 'JSON inválido',
} as const;

type Ctx = z.RefinementCtx;

function fail(ctx: Ctx, message: string, path?: PropertyKey[]): void {
  ctx.addIssue(
    path ? { code: 'custom', message, path } : { code: 'custom', message },
  );
}

/* ----- Query de listado (GET /crm/activities) ----- */

/** UUID opcional de query: vacío o ausente = sin filtro. */
const optionalUuidQuery = (message: string) =>
  z.preprocess(queryText, z.string().optional()).transform((raw, ctx) => {
    if (raw === undefined) return undefined;
    const id = uuidOrNull(raw);
    if (id === null) {
      fail(ctx, message);
      return z.NEVER;
    }
    return id;
  });

export const listActivitiesQuerySchema = z.object({
  dealId: optionalUuidQuery(ACTIVITY_MESSAGES.dealId),
  clientId: optionalUuidQuery(ACTIVITY_MESSAGES.clientId),
  userId: optionalUuidQuery(ACTIVITY_MESSAGES.userId),
  type: z.preprocess(queryText, z.string().optional()).superRefine((v, ctx) => {
    if (v !== undefined && !ACTIVITY_TYPES.has(v))
      fail(ctx, ACTIVITY_MESSAGES.type);
  }),
  status: z
    .preprocess(queryText, z.string().optional())
    .superRefine((v, ctx) => {
      if (v !== undefined && v !== 'pending' && v !== 'completed') {
        fail(ctx, ACTIVITY_MESSAGES.status);
      }
    }),
  page: pageQuery,
  limit: limitQuery,
});

export type ListActivitiesQueryInput = z.infer<
  typeof listActivitiesQuerySchema
>;

/* ----- Crear (POST /crm/activities) ----- */

/** UUID opcional del body: null o ausente = no vinculado; si llega, debe ser UUID válido. */
const optionalUuidField = (message: string) =>
  z
    .string({ error: ACTIVITY_MESSAGES.json })
    .superRefine((v, ctx) => {
      if (uuidOrNull(v) === null) fail(ctx, message);
    })
    .nullish();

export const createActivitySchema = z
  .object({
    dealId: optionalUuidField(ACTIVITY_MESSAGES.dealId),
    clientId: optionalUuidField(ACTIVITY_MESSAGES.clientId),
    type: z
      .string({ error: ACTIVITY_MESSAGES.json })
      .nullish()
      .transform((v) => v ?? '')
      .superRefine((v, ctx) => {
        if (!ACTIVITY_TYPES.has(v)) fail(ctx, ACTIVITY_MESSAGES.type);
      }),
    title: z
      .string({ error: ACTIVITY_MESSAGES.json })
      .nullish()
      .transform((v) => (v ?? '').trim())
      .superRefine((v, ctx) => {
        const n = runeLength(v);
        if (n < 2 || n > 120) fail(ctx, ACTIVITY_MESSAGES.title);
      }),
    description: z
      .string({ error: ACTIVITY_MESSAGES.json })
      .superRefine((v, ctx) => {
        if (runeLength(v.trim()) > 5000)
          fail(ctx, ACTIVITY_MESSAGES.description);
      })
      .nullish(),
    scheduledAt: z
      .string({ error: ACTIVITY_MESSAGES.json })
      .superRefine((v, ctx) => {
        if (parseIsoUtc(v) === null) fail(ctx, ACTIVITY_MESSAGES.scheduledAt);
      })
      .nullish(),
  })
  .superRefine((body, ctx) => {
    // Las comprobaciones entre campos van después de las de cada campo, en el mismo orden que Go.
    const scheduled =
      body.scheduledAt == null ? null : parseIsoUtc(body.scheduledAt);
    if (requiresScheduledAt(body.type) && scheduled === null) {
      fail(ctx, ACTIVITY_MESSAGES.scheduledAtRequired, ['scheduledAt']);
    }
    if (body.dealId == null && body.clientId == null) {
      fail(ctx, ACTIVITY_MESSAGES.link, ['clientId']);
    }
  });

export type CreateActivityBody = z.infer<typeof createActivitySchema>;

export function toCreateActivityInput(
  body: CreateActivityBody,
): CreateActivityInput {
  return {
    dealId: body.dealId == null ? null : uuidOrNull(body.dealId),
    clientId: body.clientId == null ? null : uuidOrNull(body.clientId),
    type: body.type,
    title: body.title,
    description: body.description == null ? null : body.description.trim(),
    scheduledAt:
      body.scheduledAt == null ? null : parseIsoUtc(body.scheduledAt),
  };
}

/* ----- Completar (POST /crm/activities/:id/complete) ----- */

export const completeActivitySchema = z.object({
  resultNotes: z
    .string({ error: ACTIVITY_MESSAGES.json })
    .superRefine((v, ctx) => {
      if (runeLength(v.trim()) > 2000) fail(ctx, ACTIVITY_MESSAGES.resultNotes);
    })
    .nullish(),
});

export type CompleteActivityBody = z.infer<typeof completeActivitySchema>;

/** Cuerpo opcional: sin cuerpo o sin resultNotes = null (NULL en la bitácora). */
export function toResultNotes(
  body: CompleteActivityBody | undefined,
): string | null {
  const notes = body?.resultNotes;
  return notes == null ? null : notes.trim();
}
