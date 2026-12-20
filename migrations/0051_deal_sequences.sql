-- 0051_deal_sequences.sql
-- Consecutivo por tenant para Leads / Tratos del CRM (LEAD000001...).

ALTER TABLE crm_deals
  ADD COLUMN IF NOT EXISTS code text;

CREATE TABLE IF NOT EXISTS "tenant_deal_sequences" (
  "tenant_id" uuid PRIMARY KEY REFERENCES "tenants"("id") ON DELETE CASCADE,
  "next_number" integer NOT NULL DEFAULT 1,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

WITH numbered AS (
  SELECT id, tenant_id,
    ROW_NUMBER() OVER (PARTITION BY tenant_id ORDER BY created_at ASC, id ASC) AS seq
  FROM crm_deals
  WHERE code IS NULL OR code = ''
)
UPDATE crm_deals d
SET code = 'LEAD' || LPAD(n.seq::text, 6, '0')
FROM numbered n
WHERE d.id = n.id;

INSERT INTO tenant_deal_sequences (tenant_id, next_number)
SELECT tenant_id, COALESCE(MAX(NULLIF(regexp_replace(code, '\D', '', 'g'), '')::bigint), 0) + 1
FROM crm_deals
WHERE code ~ '^LEAD[0-9]+$'
GROUP BY tenant_id
ON CONFLICT (tenant_id) DO NOTHING;

CREATE UNIQUE INDEX IF NOT EXISTS idx_crm_deals_tenant_code
  ON crm_deals (tenant_id, code)
  WHERE code IS NOT NULL AND code <> '';
