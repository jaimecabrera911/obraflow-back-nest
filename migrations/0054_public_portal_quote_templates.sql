-- 0054_public_portal_quote_templates.sql
-- Portal público del cliente, formulario público de cotización, plantillas de presupuesto, avance de obra
-- e idempotencia de gastos.

ALTER TABLE budgets
  ADD COLUMN IF NOT EXISTS sent_at timestamptz,
  ADD COLUMN IF NOT EXISTS opened_at timestamptz;

-- Solo se guarda el hash SHA-256 del token; el token en claro nunca se persiste.
CREATE TABLE IF NOT EXISTS portal_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  budget_id uuid REFERENCES budgets(id) ON DELETE CASCADE,
  project_id uuid REFERENCES projects(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT portal_links_single_target CHECK ((budget_id IS NULL) <> (project_id IS NULL))
);

CREATE UNIQUE INDEX IF NOT EXISTS portal_links_active_budget
  ON portal_links (tenant_id, budget_id) WHERE revoked_at IS NULL AND budget_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS portal_links_active_project
  ON portal_links (tenant_id, project_id) WHERE revoked_at IS NULL AND project_id IS NOT NULL;

-- Evidencia de la firma de órdenes de cambio desde el portal.
ALTER TABLE project_change_orders
  ADD COLUMN IF NOT EXISTS signer_name text,
  ADD COLUMN IF NOT EXISTS signer_id_number text,
  ADD COLUMN IF NOT EXISTS signer_ip text,
  ADD COLUMN IF NOT EXISTS signer_user_agent text;

ALTER TABLE crm_deals ADD COLUMN IF NOT EXISTS origin text;

CREATE TABLE IF NOT EXISTS budget_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  project_type text NOT NULL,
  tax_scheme text NOT NULL,
  percentages jsonb NOT NULL,
  chapters jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS budget_templates_tenant_idx ON budget_templates (tenant_id, created_at DESC);

-- Esquema heredado con tablas de permisos normalizadas (role_permissions.permission_id es NOT NULL).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'permissions') THEN
    INSERT INTO permissions (id, module_id, key, description, is_active)
    SELECT gen_random_uuid(), pm.id, 'schedule.progress', 'Reportar avance de las actividades del cronograma', true
    FROM permission_modules pm
    WHERE pm.slug = 'schedule'
    ON CONFLICT (key) DO NOTHING;
  END IF;
END $$;

-- El residente (rol de sistema member) puede reportar avance sin gestionar el cronograma.
INSERT INTO role_permissions (role_id, permission_key)
SELECT r.id, 'schedule.progress'
FROM roles r
WHERE r.is_system = true AND r.name IN ('owner', 'admin', 'member')
ON CONFLICT (role_id, permission_key) DO NOTHING;

-- Idempotencia de gastos: la app los encola sin conexión y reintenta.
ALTER TABLE project_expenses ADD COLUMN IF NOT EXISTS client_request_id uuid;
CREATE UNIQUE INDEX IF NOT EXISTS project_expenses_client_request_unique
  ON project_expenses (tenant_id, client_request_id) WHERE client_request_id IS NOT NULL;
