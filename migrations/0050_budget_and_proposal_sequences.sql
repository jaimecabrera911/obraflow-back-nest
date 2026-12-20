-- 0050_budget_and_proposal_sequences.sql
-- Consecutivos por tenant para Presupuestos (PRE000001) y Propuestas (PRO000001),
-- siguiendo el mismo patrón de tenant_project_sequences (0023_project_sequence.sql).

ALTER TABLE budgets
  ADD COLUMN IF NOT EXISTS code text,
  ADD COLUMN IF NOT EXISTS proposal_code text;

CREATE TABLE IF NOT EXISTS "tenant_budget_sequences" (
  "tenant_id" uuid PRIMARY KEY REFERENCES "tenants"("id") ON DELETE CASCADE,
  "next_number" integer NOT NULL DEFAULT 1,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "tenant_proposal_sequences" (
  "tenant_id" uuid PRIMARY KEY REFERENCES "tenants"("id") ON DELETE CASCADE,
  "next_number" integer NOT NULL DEFAULT 1,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

-- Backfill de consecutivos de presupuesto (PRE000001...) para filas existentes sin código.
WITH numbered AS (
  SELECT id, tenant_id,
    ROW_NUMBER() OVER (PARTITION BY tenant_id ORDER BY created_at ASC, id ASC) AS seq
  FROM budgets
  WHERE code IS NULL OR code = ''
)
UPDATE budgets b
SET code = 'PRE' || LPAD(n.seq::text, 6, '0')
FROM numbered n
WHERE b.id = n.id;

-- Backfill de consecutivos de propuesta (PRO000001...) para presupuestos enviados/aprobados/congelados.
WITH numbered_proposals AS (
  SELECT id, tenant_id,
    ROW_NUMBER() OVER (PARTITION BY tenant_id ORDER BY updated_at ASC, id ASC) AS seq
  FROM budgets
  WHERE (proposal_code IS NULL OR proposal_code = '')
    AND status IN ('sent', 'approved', 'frozen')
)
UPDATE budgets b
SET proposal_code = 'PRO' || LPAD(n.seq::text, 6, '0')
FROM numbered_proposals n
WHERE b.id = n.id;

INSERT INTO tenant_budget_sequences (tenant_id, next_number)
SELECT tenant_id, COALESCE(MAX(NULLIF(regexp_replace(code, '\D', '', 'g'), '')::bigint), 0) + 1
FROM budgets
WHERE code ~ '^PRE[0-9]+$'
GROUP BY tenant_id
ON CONFLICT (tenant_id) DO NOTHING;

INSERT INTO tenant_proposal_sequences (tenant_id, next_number)
SELECT tenant_id, COALESCE(MAX(NULLIF(regexp_replace(proposal_code, '\D', '', 'g'), '')::bigint), 0) + 1
FROM budgets
WHERE proposal_code ~ '^PRO[0-9]+$'
GROUP BY tenant_id
ON CONFLICT (tenant_id) DO NOTHING;

CREATE UNIQUE INDEX IF NOT EXISTS idx_budgets_tenant_code
  ON budgets (tenant_id, code)
  WHERE code IS NOT NULL AND code <> '';

CREATE UNIQUE INDEX IF NOT EXISTS idx_budgets_tenant_proposal_code
  ON budgets (tenant_id, proposal_code)
  WHERE proposal_code IS NOT NULL AND proposal_code <> '';
