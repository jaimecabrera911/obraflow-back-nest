-- 0059_expense_review_comments.sql
-- Revisión de gastos con motivo e historial, comentarios sobre gastos y avisos que apuntan a un gasto.

ALTER TABLE project_expenses ADD COLUMN IF NOT EXISTS review_reason text;

CREATE TABLE IF NOT EXISTS project_expense_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  expense_id uuid NOT NULL REFERENCES project_expenses(id) ON DELETE CASCADE,
  action text NOT NULL CHECK (action IN ('approved', 'rejected', 'resubmitted')),
  reason text,
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS project_expense_reviews_idx ON project_expense_reviews (expense_id, created_at);

ALTER TABLE comments ADD COLUMN IF NOT EXISTS expense_id uuid REFERENCES project_expenses(id) ON DELETE CASCADE;
ALTER TABLE comments DROP CONSTRAINT IF EXISTS comments_one_target;
ALTER TABLE comments ADD CONSTRAINT comments_one_target CHECK (num_nonnulls(deal_id, task_id, expense_id) = 1);
CREATE INDEX IF NOT EXISTS comments_expense_idx ON comments (tenant_id, expense_id, created_at) WHERE expense_id IS NOT NULL;

-- Un aviso de gasto apunta al gasto y guarda la obra para poder abrirlo.
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS project_id uuid REFERENCES projects(id) ON DELETE CASCADE;
ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_entity_type_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_entity_type_check CHECK (entity_type IN ('budget', 'project', 'expense'));
