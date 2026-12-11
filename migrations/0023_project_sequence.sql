CREATE TABLE IF NOT EXISTS "tenant_project_sequences" (
	"tenant_id" uuid PRIMARY KEY REFERENCES "tenants"("id") ON DELETE CASCADE,
	"next_number" integer NOT NULL DEFAULT 1,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

-- Backfill: cada tenant arranca después de los PMMNNNNN que ya tenga.
INSERT INTO tenant_project_sequences (tenant_id, next_number)
SELECT tenant_id, COALESCE(MAX(NULLIF(regexp_replace(code, '\D', '', 'g'), '')::bigint), 0) + 1
FROM projects
WHERE code ~ '^P[0-9]+$'
GROUP BY tenant_id
ON CONFLICT (tenant_id) DO NOTHING;
