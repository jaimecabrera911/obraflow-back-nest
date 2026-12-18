import { z } from 'zod';

export const SaveSupplierCategoryBody = z.object({
  name: z
    .string({ error: 'JSON inválido' })
    .trim()
    .min(2, 'El nombre debe tener entre 2 y 60 caracteres')
    .max(60, 'El nombre debe tener entre 2 y 60 caracteres'),
  isActive: z.boolean({ error: 'JSON inválido' }).optional(),
});
export type SaveSupplierCategoryBodyInput = z.output<
  typeof SaveSupplierCategoryBody
>;
