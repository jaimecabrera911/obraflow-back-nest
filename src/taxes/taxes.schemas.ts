import { z } from 'zod';
import { parseUuid } from '../common/http/helpers.js';
import { TAX_KINDS } from './taxes.types.js';

export const SaveTaxRateBody = z.object({
  name: z
    .string({ error: 'JSON inválido' })
    .trim()
    .min(2, 'El nombre debe tener entre 2 y 80 caracteres')
    .max(80, 'El nombre debe tener entre 2 y 80 caracteres'),
  kind: z.enum(TAX_KINDS, {
    error: 'Tipo inválido; use iva, impoconsumo, retention u other',
  }),
  ratePercent: z
    .number({ error: 'JSON inválido' })
    .min(0, 'La tasa debe estar entre 0 y 100')
    .max(100, 'La tasa debe estar entre 0 y 100'),
  isActive: z.boolean({ error: 'JSON inválido' }).optional(),
});
export type SaveTaxRateBodyInput = z.output<typeof SaveTaxRateBody>;

export const TAX_ID_MESSAGE = 'El ID del impuesto debe ser un UUID válido';
export const parseTaxId = (raw: string): string =>
  parseUuid(raw, TAX_ID_MESSAGE);
