-- Catálogo de bancos por tenant y banco asociado a cada abono.
CREATE TABLE IF NOT EXISTS "banks" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "is_active" boolean NOT NULL DEFAULT true,
  "sort_order" integer NOT NULL DEFAULT 0,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "banks_tenant_name_unique" ON "banks" ("tenant_id", lower("name"));
CREATE INDEX IF NOT EXISTS "banks_tenant_idx" ON "banks" ("tenant_id", "sort_order", lower("name"));

ALTER TABLE "project_payments" ADD COLUMN IF NOT EXISTS "bank_id" uuid REFERENCES "banks"("id") ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS "project_payments_bank_idx" ON "project_payments" ("tenant_id", "bank_id");

-- Bancos base para los tenants existentes (los nuevos los reciben al consultar por primera vez).
INSERT INTO banks (tenant_id, name, sort_order)
SELECT t.id, v.name, v.ord
FROM tenants t
CROSS JOIN (VALUES
  ('Bancolombia', 1),
  ('Banco de Bogotá', 2),
  ('Davivienda', 3),
  ('Banco Popular', 4),
  ('Banco de Occidente', 5),
  ('BBVA Colombia', 6),
  ('Banco Caja Social', 7),
  ('Scotiabank Colpatria', 8),
  ('Banco AV Villas', 9),
  ('Banco Agrario', 10),
  ('Banco Falabella', 11),
  ('Banco Pichincha', 12),
  ('Banco W', 13),
  ('Nu Colombia', 14),
  ('Nequi', 15),
  ('Daviplata', 16)
) AS v(name, ord)
ON CONFLICT DO NOTHING;
