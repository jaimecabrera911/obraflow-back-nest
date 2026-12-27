-- 0055_requests_approvals_notifications_closeout.sql
-- Solicitudes del residente, gastos por aprobar, respuesta del cliente en el portal, notificaciones y cierre de obra.

-- Gasto por encima del presupuesto: se guarda en 'pending' y no cuenta como ejecutado hasta aprobarse.
ALTER TABLE project_expenses
  ADD COLUMN IF NOT EXISTS approval_status text NOT NULL DEFAULT 'approved'
    CHECK (approval_status IN ('approved', 'pending', 'rejected')),
  ADD COLUMN IF NOT EXISTS reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reviewed_at timestamptz;

-- Rechazo de órdenes de cambio por el cliente. Estados: draft | pending_signature | approved | rejected.
ALTER TABLE project_change_orders
  ADD COLUMN IF NOT EXISTS rejection_comment text,
  ADD COLUMN IF NOT EXISTS rejected_by_name text;

-- El enlace de presupuesto muestra el saldo solo si quien lo creó tenía payments.view.
ALTER TABLE portal_links ADD COLUMN IF NOT EXISTS include_balance boolean NOT NULL DEFAULT false;

ALTER TABLE budgets
  ADD COLUMN IF NOT EXISTS changes_requested_at timestamptz,
  ADD COLUMN IF NOT EXISTS change_request_comment text,
  ADD COLUMN IF NOT EXISTS change_requested_by text;

CREATE TABLE IF NOT EXISTS notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type text NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  entity_type text NOT NULL CHECK (entity_type IN ('budget', 'project')),
  entity_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz
);
CREATE INDEX IF NOT EXISTS notifications_user_idx ON notifications (tenant_id, user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS project_closeouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id uuid NOT NULL UNIQUE REFERENCES projects(id) ON DELETE CASCADE,
  delivery_notes text NOT NULL DEFAULT '',
  warranty_months integer NOT NULL CHECK (warranty_months BETWEEN 0 AND 120),
  signer_name text NOT NULL,
  signer_id_number text NOT NULL,
  client_signature text NOT NULL,
  signer_ip text,
  signer_user_agent text,
  delivered_at timestamptz NOT NULL DEFAULT now(),
  warranty_until timestamptz NOT NULL,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL
);
