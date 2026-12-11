import { z } from 'zod';

/**
 * Primer valor de un parámetro de query, o undefined si falta o está vacío.
 * Equivale a url.Values.Get de Go: un valor repetido usa el primero y un valor no textual (objeto) cuenta como ausente.
 */
export function queryText(raw: unknown): string | undefined {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return typeof value === 'string' && value !== '' ? value : undefined;
}

const INT_RE = /^[+-]?\d+$/;

function intQuery(message: string, min: number, max: number, fallback: number) {
  return z
    .preprocess(
      queryText,
      z
        .string({ error: message })
        .refine(
          (raw) => {
            if (!INT_RE.test(raw)) return false;
            const n = Number(raw);
            return Number.isSafeInteger(n) && n >= min && n <= max;
          },
          { error: message },
        )
        .optional(),
    )
    .transform((v) => (v === undefined ? fallback : Number(v)));
}

/** Equivale a parsePageLimit (Go, crm/clients.go) para `page`: entero > 0, por defecto 1. */
export const pageQuery = intQuery(
  'La página debe ser un entero positivo',
  1,
  Number.MAX_SAFE_INTEGER,
  1,
);

/** Equivale a parsePageLimit (Go) para `limit`: entero entre 1 y 100, por defecto 20. */
export const limitQuery = intQuery(
  'El límite debe estar entre 1 y 100',
  1,
  100,
  20,
);
