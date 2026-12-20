-- Acuerdos de pago del presupuesto: hitos con descripción y porcentaje del total contractual.
ALTER TABLE "budgets" ADD COLUMN IF NOT EXISTS "payment_agreements" jsonb NOT NULL DEFAULT '[]'::jsonb;
