-- Directorio de proveedores y ofertas (N:M proveedor-insumo del catálogo).
CREATE TABLE IF NOT EXISTS "suppliers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
	"name" text NOT NULL,
	"category" text NOT NULL DEFAULT 'general',
	"document_type" text,
	"tax_id" text,
	"phone" text,
	"email" text,
	"bank_info" text,
	"notes" text,
	"is_active" boolean NOT NULL DEFAULT true,
	"created_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "suppliers_tenant_idx" ON "suppliers" ("tenant_id", "category", "name");

CREATE TABLE IF NOT EXISTS "supplier_offerings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
	"supplier_id" uuid NOT NULL REFERENCES "suppliers"("id") ON DELETE CASCADE,
	"catalog_item_id" uuid NOT NULL REFERENCES "catalog_items"("id") ON DELETE CASCADE,
	"unit_price" bigint NOT NULL DEFAULT 0,
	"supplier_sku" text,
	"lead_time_days" integer,
	"is_preferred" boolean NOT NULL DEFAULT false,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "supplier_offerings_unique" UNIQUE ("supplier_id", "catalog_item_id")
);
CREATE INDEX IF NOT EXISTS "supplier_offerings_item_idx" ON "supplier_offerings" ("tenant_id", "catalog_item_id");

ALTER TABLE "project_expenses" ADD COLUMN IF NOT EXISTS "supplier_id" uuid REFERENCES "suppliers"("id") ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS "project_expenses_supplier_idx" ON "project_expenses" ("tenant_id", "supplier_id");

-- Esquema heredado con tablas de permisos normalizadas (role_permissions.permission_id es NOT NULL).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'permissions') THEN
    INSERT INTO permissions (id, module_id, key, description, is_active)
    SELECT gen_random_uuid(), pm.id, p.key, p.description, true
    FROM (VALUES
      ('costing', 'suppliers.view', 'Ver proveedores'),
      ('costing', 'suppliers.manage', 'Crear, editar y eliminar proveedores')
    ) AS p(module_slug, key, description)
    JOIN permission_modules pm ON pm.slug = p.module_slug
    ON CONFLICT (key) DO NOTHING;
  END IF;
END $$;

-- Permisos: owner/admin ven y gestionan; member solo ve.
INSERT INTO role_permissions (role_id, permission_key)
SELECT r.id, p.key
FROM roles r
CROSS JOIN (VALUES ('suppliers.view'), ('suppliers.manage')) AS p(key)
WHERE r.is_system = true AND r.name IN ('owner', 'admin')
ON CONFLICT (role_id, permission_key) DO NOTHING;

INSERT INTO role_permissions (role_id, permission_key)
SELECT r.id, 'suppliers.view'
FROM roles r
WHERE r.is_system = true AND r.name = 'member'
ON CONFLICT (role_id, permission_key) DO NOTHING;
