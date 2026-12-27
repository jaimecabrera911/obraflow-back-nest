ALTER TABLE "project_expenses" ADD COLUMN IF NOT EXISTS "budget_item_id" text;

CREATE INDEX IF NOT EXISTS "project_expenses_budget_item_idx" ON "project_expenses" ("tenant_id", "project_id", "budget_item_id");
