CREATE UNIQUE INDEX projects_tenant_budget_unique ON projects (tenant_id, budget_id) WHERE budget_id IS NOT NULL;
