import { z } from 'zod';
import { parseIsoDate } from '../documents/calendar-days.js';

const dateField = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'La fecha debe tener formato AAAA-MM-DD')
  .refine((value) => parseIsoDate(value) !== null, 'La fecha del abono no es válida');

const amountField = z
  .number({ error: 'El valor del abono debe ser numérico' })
  .positive('El abono debe ser mayor a 0')
  .max(1e13, 'El valor del abono es demasiado alto');

const methodField = z
  .string()
  .trim()
  .min(1, 'El método de pago es obligatorio')
  .max(120, 'El método de pago no puede superar 120 caracteres');

const referenceField = z
  .string()
  .trim()
  .max(200, 'La referencia no puede superar 200 caracteres')
  .nullish();

const bankIdField = z
  .string()
  .trim()
  .refine(
    (value) =>
      value === '' ||
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value),
    'El banco debe ser un UUID válido',
  )
  .nullish();

/** Cuenta de la empresa; fija el banco del abono. '' o null = sin cuenta. */
const bankAccountIdField = z.union([z.uuid('La cuenta debe ser un UUID válido'), z.literal('')]).nullish();

export const CreatePaymentBody = z
  .object({
    amount: amountField,
    method: methodField,
    date: dateField.optional(),
    reference: referenceField,
    bankId: bankIdField,
    bankAccountId: bankAccountIdField,
  })
  .strict();

export type CreatePaymentBodyInput = z.output<typeof CreatePaymentBody>;

export const UpdatePaymentBody = z
  .object({
    amount: amountField.optional(),
    method: methodField.optional(),
    date: dateField.optional(),
    reference: referenceField,
    bankId: bankIdField,
    bankAccountId: bankAccountIdField,
  })
  .strict()
  .refine((body) => Object.keys(body).length > 0, {
    message: 'Debes enviar al menos un campo para actualizar',
  });

export type UpdatePaymentBodyInput = z.output<typeof UpdatePaymentBody>;

export const VoidPaymentBody = z
  .object({
    reason: z
      .string()
      .trim()
      .min(1, 'El motivo de anulación es obligatorio')
      .max(200, 'El motivo no puede superar 200 caracteres'),
  })
  .strict();

export type VoidPaymentBodyInput = z.output<typeof VoidPaymentBody>;

/** Body legacy de `POST /crm/projects/:id/payments` (se mantiene compatible). */
export const LegacyPaymentBody = z
  .object({
    amount: amountField,
    method: methodField,
    date: dateField.optional(),
  })
  .strict();

export type LegacyPaymentBodyInput = z.output<typeof LegacyPaymentBody>;

export const PROJECT_ID_MESSAGE = 'El ID del proyecto debe ser un UUID válido';
export const PAYMENT_ID_MESSAGE = 'El ID del abono debe ser un UUID válido';
