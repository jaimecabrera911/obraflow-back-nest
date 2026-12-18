-- Impuestos (Colombia) configurables por tenant y asociables, de forma opcional, a los insumos del catálogo.
CREATE TABLE IF NOT EXISTS "tax_rates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
	"name" text NOT NULL,
	"kind" text NOT NULL CHECK ("kind" IN ('iva', 'impoconsumo', 'retention', 'other')),
	"rate_percent" numeric(7,3) NOT NULL CHECK ("rate_percent" >= 0 AND "rate_percent" <= 100),
	"is_active" boolean NOT NULL DEFAULT true,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tax_rates_tenant_name_unique" UNIQUE ("tenant_id", "name")
);

CREATE TABLE IF NOT EXISTS "catalog_item_taxes" (
	"catalog_item_id" uuid NOT NULL REFERENCES "catalog_items"("id") ON DELETE CASCADE,
	"tax_rate_id" uuid NOT NULL REFERENCES "tax_rates"("id") ON DELETE RESTRICT,
	PRIMARY KEY ("catalog_item_id", "tax_rate_id")
);
CREATE INDEX IF NOT EXISTS "catalog_item_taxes_rate_idx" ON "catalog_item_taxes" ("tax_rate_id");

-- false: unit_cost es el valor antes de impuestos; true: ya incluye los impuestos asociados.
ALTER TABLE "catalog_items" ADD COLUMN IF NOT EXISTS "price_includes_tax" boolean NOT NULL DEFAULT false;
