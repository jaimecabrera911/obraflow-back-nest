import { z } from 'zod';

const name = z
  .string({ error: 'El nombre es obligatorio' })
  .trim()
  .min(1, 'El nombre es obligatorio')
  .max(60, 'El nombre no puede superar 60 caracteres');
const sortOrder = z.number().int().min(0).max(10_000);

export const CreatePaymentMethodBody = z.strictObject({
  name,
  requiresBank: z.boolean().default(false),
  isActive: z.boolean().default(true),
  sortOrder: sortOrder.optional(),
});
export const UpdatePaymentMethodBody = z
  .strictObject({
    name: name.optional(),
    requiresBank: z.boolean().optional(),
    isActive: z.boolean().optional(),
    sortOrder: sortOrder.optional(),
  })
  .refine((body) => Object.keys(body).length > 0, { message: 'Debes enviar al menos un campo para actualizar' });

const bankId = z.uuid('El banco debe ser un UUID válido');
const accountType = z.enum(['savings', 'checking'], { error: 'El tipo de cuenta debe ser savings o checking' });
const accountNumber = z
  .string({ error: 'El número de cuenta es obligatorio' })
  .trim()
  .max(40, 'El número de cuenta no puede superar 40 caracteres')
  .regex(/^[0-9][0-9 -]*$/, 'El número de cuenta solo admite dígitos, espacios y guiones');

export const CreateBankAccountBody = z.strictObject({
  bankId,
  accountType,
  accountNumber,
  isActive: z.boolean().default(true),
});
export const UpdateBankAccountBody = z
  .strictObject({
    bankId: bankId.optional(),
    accountType: accountType.optional(),
    accountNumber: accountNumber.optional(),
    isActive: z.boolean().optional(),
  })
  .refine((body) => Object.keys(body).length > 0, { message: 'Debes enviar al menos un campo para actualizar' });
