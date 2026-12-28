import { z } from 'zod';
import { cleanCommentHtml, hasVisibleText, MAX_COMMENT_HTML } from '../comments/comments.logic.js';
import { safeSignature } from '../documents/builders/closeout.builder.js';

const MAX_SIGNATURE_CHARS = 500_000;

const date = z.iso.date('La fecha debe tener formato AAAA-MM-DD');

const item = z.object({
  label: z.string().trim().min(1, 'Cada ítem necesita una descripción').max(200),
  status: z.enum(['ok', 'observed', 'na']).nullable().default(null),
});

/** Texto plano o HTML del editor enriquecido; el HTML se limpia con las mismas reglas de los comentarios. */
const observations = z
  .string()
  .trim()
  .max(MAX_COMMENT_HTML, 'Las observaciones son demasiado largas')
  .transform((value) => {
    if (!value.startsWith('<')) return value;
    const html = cleanCommentHtml(value);
    return hasVisibleText(html) ? html : '';
  });

const fields = {
  deliveryDate: date,
  warrantyMonths: z.number().int().min(0).max(120),
  deliveredByUserId: z.uuid('El responsable de la entrega no es válido'),
  receiverName: z.string().trim().max(150),
  receiverIdNumber: z.string().trim().max(30),
  receiverRole: z.string().trim().max(100),
  items: z.array(item).max(40, 'Máximo 40 ítems'),
  observations,
  remediationDate: date.nullable(),
  attachments: z.array(z.string().max(200)).max(10, 'Máximo 10 archivos adjuntos'),
};

const type = z.enum(['partial', 'final'], { error: 'Tipo de acta inválido' });

/** Borrador: solo `type` es obligatorio; lo que no llega conserva su valor. */
export const DraftBody = z.object(fields).partial().extend({ type });

const signature = z
  .string()
  .max(MAX_SIGNATURE_CHARS, 'La imagen de la firma es demasiado grande')
  .refine((value) => safeSignature(value) !== null, 'La firma debe ser una imagen PNG o JPEG, o la firma dibujada');

export const EmitBody = z
  .object({
    ...fields,
    type,
    receiverName: fields.receiverName.min(2, 'Ingresa el nombre de quien recibe'),
    receiverIdNumber: fields.receiverIdNumber.min(3, 'Ingresa el documento de quien recibe'),
    receiverRole: fields.receiverRole.default(''),
    observations: observations.default(''),
    remediationDate: fields.remediationDate.default(null),
    attachments: fields.attachments.default([]),
    contractorSignature: signature,
    clientSignature: signature,
    accepted: z.literal(true, { error: 'Debes confirmar la aceptación del acta' }),
  })
  .superRefine((act, ctx) => {
    const fail = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
    if (act.items.some((i) => i.status === null)) fail('items', 'Todos los ítems deben tener un estado');
    if (!act.items.some((i) => i.status === 'observed')) return;
    if (!act.observations) fail('observations', 'Describe las observaciones pendientes');
    if (!act.remediationDate) fail('remediationDate', 'Indica la fecha de corrección de las observaciones');
    else if (act.remediationDate < act.deliveryDate)
      fail('remediationDate', 'La fecha de corrección no puede ser anterior a la de entrega');
  });

export type DraftInput = z.output<typeof DraftBody>;
export type EmitInput = z.output<typeof EmitBody>;
