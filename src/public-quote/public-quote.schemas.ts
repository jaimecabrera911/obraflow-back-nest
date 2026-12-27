import { z } from 'zod';

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((value) => value || null);

const optionalUuid = z
  .union([z.uuid('Identificador inválido'), z.literal('')])
  .nullish()
  .transform((value) => value || null);

export const PublicQuoteBody = z.strictObject({
  name: z.string().trim().min(2, 'Escribe tu nombre').max(150),
  phone: z
    .string()
    .trim()
    .max(30)
    .refine((value) => value.replace(/\D/g, '').length >= 7, 'Escribe un teléfono válido'),
  email: z
    .union([z.literal(''), z.string().trim().toLowerCase().pipe(z.email('Correo inválido').max(150))])
    .nullish()
    .transform((value) => value || null),
  address: optionalText(200),
  departmentId: optionalUuid,
  cityId: optionalUuid,
  projectType: z.string().trim().min(1, 'Indica el tipo de proyecto').max(60),
  /** En pesos; en el CRM se guarda en centavos. */
  estimatedBudget: z.number().min(0).max(1e12).nullish(),
  notes: optionalText(2000),
  /** Campo trampa: las personas lo dejan vacío. */
  website: z.string().max(200).nullish(),
});

export type PublicQuoteInput = z.output<typeof PublicQuoteBody>;
