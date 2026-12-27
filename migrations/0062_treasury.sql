-- 0062_treasury.sql
-- Cuentas bancarias (empresa y proveedores), medios de pago por empresa y su uso en abonos, gastos y proveedores.

CREATE TABLE IF NOT EXISTS payment_methods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name text NOT NULL,
  requires_bank boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS payment_methods_tenant_name_unique ON payment_methods (tenant_id, lower(name));

-- Base para los tenants existentes (los nuevos los reciben en el primer uso).
INSERT INTO payment_methods (tenant_id, name, requires_bank, sort_order)
SELECT t.id, v.name, v.requires_bank, v.ord
FROM tenants t
CROSS JOIN (VALUES
  ('Transferencia', true, 1),
  ('Efectivo', false, 2),
  ('Consignación', true, 3),
  ('Tarjeta', true, 4),
  ('Cheque', true, 5),
  ('Otro', false, 6)
) AS v(name, requires_bank, ord)
ON CONFLICT DO NOTHING;

-- supplier_id NULL = cuenta de la empresa.
CREATE TABLE IF NOT EXISTS bank_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bank_id uuid NOT NULL REFERENCES banks(id),
  supplier_id uuid REFERENCES suppliers(id) ON DELETE CASCADE,
  account_type text NOT NULL CHECK (account_type IN ('savings', 'checking')),
  account_number text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- El mismo número con otros espacios o guiones es la misma cuenta.
CREATE UNIQUE INDEX IF NOT EXISTS bank_accounts_number_unique ON bank_accounts
  (tenant_id, bank_id, COALESCE(supplier_id, '00000000-0000-0000-0000-000000000000'::uuid), regexp_replace(account_number, '[^0-9]', '', 'g'));
CREATE INDEX IF NOT EXISTS bank_accounts_owner_idx ON bank_accounts (tenant_id, supplier_id);

ALTER TABLE project_payments ADD COLUMN IF NOT EXISTS bank_account_id uuid REFERENCES bank_accounts(id) ON DELETE SET NULL;
ALTER TABLE project_expenses ADD COLUMN IF NOT EXISTS payment_method text;
ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS preferred_payment_method_id uuid REFERENCES payment_methods(id) ON DELETE SET NULL;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'permission_modules') THEN
    INSERT INTO permission_modules (id, slug, name, description, is_active, scope)
    SELECT gen_random_uuid(), 'treasury', 'Tesorería', 'Cuentas bancarias de la empresa y medios de pago', true, 'TENANT'
    WHERE NOT EXISTS (SELECT 1 FROM permission_modules pm WHERE pm.slug = 'treasury');
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'permissions') THEN
    INSERT INTO permissions (id, module_id, key, description, is_active)
    SELECT gen_random_uuid(), pm.id, 'treasury.manage', 'Gestionar cuentas bancarias de la empresa y medios de pago', true
    FROM permission_modules pm
    WHERE pm.slug = 'treasury'
    ON CONFLICT (key) DO NOTHING;
  END IF;
END $$;

-- Por defecto solo el propietario.
INSERT INTO role_permissions (role_id, permission_key)
SELECT r.id, 'treasury.manage'
FROM roles r
WHERE r.is_system = true AND r.name = 'owner'
ON CONFLICT (role_id, permission_key) DO NOTHING;
