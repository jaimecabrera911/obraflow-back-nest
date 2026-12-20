-- Módulo de Cobros: amplía los abonos del cliente y registra los permisos payments.*.
ALTER TABLE "project_payments" ADD COLUMN IF NOT EXISTS "reference" text;
ALTER TABLE "project_payments" ADD COLUMN IF NOT EXISTS "voided_at" timestamp with time zone;
ALTER TABLE "project_payments" ADD COLUMN IF NOT EXISTS "voided_by" uuid REFERENCES "users"("id") ON DELETE SET NULL;
ALTER TABLE "project_payments" ADD COLUMN IF NOT EXISTS "void_reason" text;
ALTER TABLE "project_payments" ADD COLUMN IF NOT EXISTS "updated_at" timestamp with time zone DEFAULT now() NOT NULL;
CREATE INDEX IF NOT EXISTS "project_payments_active_idx" ON "project_payments" ("tenant_id", "project_id", "paid_on", "created_at") WHERE "voided_at" IS NULL;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'permission_modules'
  ) THEN
    INSERT INTO permission_modules (id, slug, name, description, is_active, scope)
    SELECT gen_random_uuid(), 'payments', 'Cobros', 'Cuentas por cobrar, hitos y abonos de clientes', true, 'TENANT'
    WHERE NOT EXISTS (
      SELECT 1 FROM permission_modules pm WHERE pm.slug = 'payments'
    );
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'permissions'
  ) THEN
    INSERT INTO permissions (id, module_id, key, description, is_active)
    SELECT gen_random_uuid(), pm.id, p.key, p.description, true
    FROM (
      VALUES
        ('payments', 'payments.view', 'Ver cobros, hitos y abonos de clientes'),
        ('payments', 'payments.manage', 'Registrar, editar y anular abonos de clientes')
    ) AS p(module_slug, key, description)
    JOIN permission_modules pm ON pm.slug = p.module_slug
    ON CONFLICT (key) DO NOTHING;
  END IF;
END $$;

-- Permisos: owner/admin ven y gestionan; member (residente) no tiene acceso por defecto.
INSERT INTO role_permissions (role_id, permission_key)
SELECT r.id, p.key
FROM roles r
CROSS JOIN (VALUES ('payments.view'), ('payments.manage')) AS p(key)
WHERE r.is_system = true AND r.name IN ('owner', 'admin')
ON CONFLICT (role_id, permission_key) DO NOTHING;
