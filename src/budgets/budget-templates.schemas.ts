import { z } from 'zod';

const percentage = z.number().min(0).max(100);

export const BudgetTemplateBody = z.strictObject({
  /** POST: id generado por el cliente (idempotente). PUT: se ignora; manda el de la ruta. */
  id: z.uuid('El ID de la plantilla debe ser un UUID válido').optional(),
  name: z.string().trim().min(2, 'El nombre debe tener al menos 2 caracteres').max(150),
  description: z.string().trim().max(1000).default(''),
  projectType: z.string().trim().min(1).max(60),
  taxScheme: z.enum(['aiu', 'iva', 'exempt']),
  percentages: z.strictObject({
    adminPercentage: percentage,
    contingencyPercentage: percentage,
    utilityPercentage: percentage,
    vatPercentage: percentage,
    sellerCommissionPercentage: percentage,
  }),
  chapters: z.array(z.record(z.string(), z.unknown())).max(100),
});

export type BudgetTemplateInput = z.output<typeof BudgetTemplateBody>;
