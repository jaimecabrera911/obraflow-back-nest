-- Comentarios de las tarjetas del CRM (tratos) y del cronograma (tareas y subtareas: ambas son project_schedule_tasks).
-- El cuerpo es HTML saneado (editor enriquecido). Si el autor se elimina, el comentario se conserva.
CREATE TABLE IF NOT EXISTS comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  deal_id uuid REFERENCES crm_deals(id) ON DELETE CASCADE,
  task_id uuid REFERENCES project_schedule_tasks(id) ON DELETE CASCADE,
  author_id uuid REFERENCES users(id) ON DELETE SET NULL,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT comments_one_target CHECK ((deal_id IS NULL) <> (task_id IS NULL))
);
CREATE INDEX IF NOT EXISTS comments_deal_idx ON comments (tenant_id, deal_id, created_at) WHERE deal_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS comments_task_idx ON comments (tenant_id, task_id, created_at) WHERE task_id IS NOT NULL;
