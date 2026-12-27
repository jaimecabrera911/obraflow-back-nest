-- 0057_project_lifecycle.sql
-- Ciclo de vida de la obra en 9 estados, con historial. Los valores ya guardados (planning, active, paused,
-- completed) se conservan.

CREATE TABLE IF NOT EXISTS project_status_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  from_status text NOT NULL,
  to_status text NOT NULL,
  note text NOT NULL,
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS project_status_history_project_idx
  ON project_status_history (tenant_id, project_id, created_at DESC);

-- El alta directa aceptaba cualquier texto: lo desconocido pasa a 'active' y queda en el historial.
INSERT INTO project_status_history (tenant_id, project_id, from_status, to_status, note)
SELECT tenant_id, id, status, 'active', 'Migración 0057: estado anterior no reconocido'
FROM projects
WHERE status NOT IN ('study', 'approved', 'planning', 'active', 'paused', 'review', 'completed', 'liquidated', 'cancelled');

UPDATE projects SET status = 'active'
WHERE status NOT IN ('study', 'approved', 'planning', 'active', 'paused', 'review', 'completed', 'liquidated', 'cancelled');

ALTER TABLE projects DROP CONSTRAINT IF EXISTS projects_status_check;
ALTER TABLE projects ADD CONSTRAINT projects_status_check
  CHECK (status IN ('study', 'approved', 'planning', 'active', 'paused', 'review', 'completed', 'liquidated', 'cancelled'));
