-- Categorías de proveedor (tabla plana, editable por tenant) y ubicación del proveedor (departamento y ciudad).
CREATE TABLE IF NOT EXISTS "supplier_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"sort_order" integer NOT NULL DEFAULT 0,
	"is_active" boolean NOT NULL DEFAULT true,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "supplier_categories_tenant_code_unique" UNIQUE ("tenant_id", "code")
);
CREATE UNIQUE INDEX IF NOT EXISTS "supplier_categories_tenant_name_unique" ON "supplier_categories" ("tenant_id", lower("name"));

ALTER TABLE "suppliers" ADD COLUMN IF NOT EXISTS "category_id" uuid REFERENCES "supplier_categories"("id") ON DELETE RESTRICT;
ALTER TABLE "suppliers" ADD COLUMN IF NOT EXISTS "department_id" uuid REFERENCES "departments"("id") ON DELETE SET NULL;
ALTER TABLE "suppliers" ADD COLUMN IF NOT EXISTS "city_id" uuid REFERENCES "cities"("id") ON DELETE SET NULL;
ALTER TABLE "suppliers" ADD COLUMN IF NOT EXISTS "address" text;
CREATE INDEX IF NOT EXISTS "suppliers_category_idx" ON "suppliers" ("category_id");

-- Categorías base para los tenants existentes (los nuevos las reciben al consultar por primera vez).
INSERT INTO supplier_categories (tenant_id, code, name, sort_order)
SELECT t.id, v.code, v.name, v.ord
FROM tenants t
CROSS JOIN (VALUES
	('material', 'Materiales / Ferretería', 1),
	('finish', 'Acabados y Diseño', 2),
	('subcontract', 'Subcontratista', 3),
	('equipment', 'Alquiler de Equipos', 4),
	('transport', 'Transporte / Acarreo', 5),
	('general', 'General', 6)
) AS v(code, name, ord)
ON CONFLICT DO NOTHING;

-- Los proveedores existentes quedan ligados a la categoría que ya tenían como texto.
UPDATE suppliers s
SET category_id = sc.id
FROM supplier_categories sc
WHERE sc.tenant_id = s.tenant_id AND sc.code = s.category AND s.category_id IS NULL;
