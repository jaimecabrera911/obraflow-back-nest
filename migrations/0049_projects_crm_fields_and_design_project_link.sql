-- 0049_projects_crm_fields_and_design_project_link.sql
-- Campos CRM/operativos para alta directa de proyectos desde el CRM
-- y vínculo opcional de design_projects hacia su proyecto padre (projects.id).

ALTER TABLE projects
  ADD COLUMN IF NOT EXISTS client_phone text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS department text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS city text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS project_type text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS assigned_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS notes text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS initial_spaces jsonb NOT NULL DEFAULT '[]'::jsonb;

CREATE INDEX IF NOT EXISTS idx_projects_tenant_deal
  ON projects (tenant_id, deal_id)
  WHERE deal_id IS NOT NULL;

ALTER TABLE design_projects
  ADD COLUMN IF NOT EXISTS project_id uuid REFERENCES projects(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_design_projects_tenant_project
  ON design_projects (tenant_id, project_id)
  WHERE project_id IS NOT NULL;
