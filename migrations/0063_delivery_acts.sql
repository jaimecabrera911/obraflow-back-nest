-- 0063_delivery_acts.sql
-- Actas de entrega de obra (parciales y final), sus archivos adjuntos y el consecutivo por empresa.

CREATE TABLE IF NOT EXISTS delivery_act_sequences (
  tenant_id uuid PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  last_number integer NOT NULL
);

CREATE TABLE IF NOT EXISTS project_delivery_acts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  number text NOT NULL,
  type text NOT NULL CHECK (type IN ('partial', 'final')),
  status text NOT NULL CHECK (status IN ('draft', 'signed')),
  delivery_date date NOT NULL,
  warranty_months integer NOT NULL CHECK (warranty_months BETWEEN 0 AND 120),
  delivered_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  delivered_by_name text NOT NULL,
  receiver_name text NOT NULL DEFAULT '',
  receiver_id_number text NOT NULL DEFAULT '',
  receiver_role text NOT NULL DEFAULT '',
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  observations text NOT NULL DEFAULT '',
  remediation_date date,
  attachment_ids uuid[] NOT NULL DEFAULT '{}',
  contractor_signature text,
  client_signature text,
  signer_ip text,
  signer_user_agent text,
  signed_at timestamptz,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (status = 'draft' OR (signed_at IS NOT NULL AND contractor_signature IS NOT NULL AND client_signature IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS project_delivery_acts_number_unique ON project_delivery_acts (tenant_id, number);
CREATE UNIQUE INDEX IF NOT EXISTS project_delivery_acts_one_draft ON project_delivery_acts (project_id) WHERE status = 'draft';
CREATE INDEX IF NOT EXISTS project_delivery_acts_project_idx ON project_delivery_acts (tenant_id, project_id, signed_at DESC);

CREATE TABLE IF NOT EXISTS project_delivery_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  content_type text NOT NULL,
  file_name text NOT NULL,
  file_size integer NOT NULL,
  storage_key text NOT NULL,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS project_delivery_files_project_idx ON project_delivery_files (tenant_id, project_id);

-- Cada acta emitida deja una entrada en la bitácora, que no se edita ni se borra.
ALTER TABLE project_daily_logs
  ADD COLUMN IF NOT EXISTS delivery_act_id uuid REFERENCES project_delivery_acts(id) ON DELETE CASCADE;
