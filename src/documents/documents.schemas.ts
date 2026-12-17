import { z } from 'zod';

/** Estado de cuenta. Mientras proyectos y abonos del portal no se persistan, llegan desde la app. */
export const StatementBody = z
  .object({
    projectName: z.string().trim().min(1, 'El nombre del proyecto es obligatorio').max(200),
    projectCode: z.string().trim().max(60).default(''),
    address: z.string().trim().max(300).default(''),
    clientName: z.string().trim().min(1, 'El nombre del cliente es obligatorio').max(200),
    contractValue: z.number({ error: 'El valor del contrato debe ser numérico' }).min(0).max(1e13),
    payments: z
      .array(
        z.object({
          date: z.string().trim().min(1, 'La fecha del abono es obligatoria').max(40),
          method: z.string().trim().max(120),
          amount: z.number({ error: 'El valor del abono debe ser numérico' }).min(0).max(1e13),
        }),
      )
      .max(200, 'Máximo 200 abonos'),
  })
  .strict();

export type StatementBodyInput = z.infer<typeof StatementBody>;
