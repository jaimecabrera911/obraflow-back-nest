import { z } from 'zod';

export const SaveBankBody = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'El nombre del banco debe tener al menos 2 caracteres')
      .max(80, 'El nombre del banco no puede superar 80 caracteres'),
    isActive: z.boolean().optional(),
  })
  .strict();

export type SaveBankBodyInput = z.output<typeof SaveBankBody>;
