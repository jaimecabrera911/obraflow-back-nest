import { z } from 'zod';

const MAX_SIGNATURE_CHARS = 500_000;
const SIGNATURE_DATA_URI = /^data:image\/(png|jpeg|svg\+xml);base64,[A-Za-z0-9+/]+={0,2}$/;

const signerName = z.string().trim().min(2, 'Ingresa el nombre de quien firma').max(150);
const signerIdNumber = z.string().trim().min(3, 'Ingresa el documento de quien firma').max(30);
const signatureImage = z
  .string()
  .max(MAX_SIGNATURE_CHARS, 'La imagen de la firma es demasiado grande')
  .regex(SIGNATURE_DATA_URI, 'La firma debe ser una imagen en formato data URI');

/** Aprobación interna de una orden de cambio: la misma evidencia que exige el portal (RN-002). */
export const InternalApprovalBody = z.object({ clientSignature: signatureImage, signerName, signerIdNumber });

/** Firma del cliente desde el portal (propuesta u orden de cambio). */
export const PortalSignatureBody = z.strictObject({
  signerName,
  signerIdNumber,
  signaturePng: signatureImage,
  termsAccepted: z.literal(true, { error: 'Debes aceptar los términos' }),
});

export type PortalSignatureInput = z.output<typeof PortalSignatureBody>;

const feedbackName = z.string().trim().min(2, 'Ingresa tu nombre').max(150);
const feedbackComment = z.string().trim().min(3, 'Escribe tu comentario').max(2000);

/** Cambios pedidos a la propuesta, o rechazo de una orden de cambio, desde el portal. */
export const PortalFeedbackBody = z.strictObject({ name: feedbackName, comment: feedbackComment });

export type PortalFeedbackInput = z.output<typeof PortalFeedbackBody>;
