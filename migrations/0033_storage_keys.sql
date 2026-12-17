-- Archivos en almacenamiento S3: la base guarda solo la clave. image_data deja de ser obligatorio
-- (las filas nuevas no lo llenan; las anteriores se trasladan con `npm run migrate:files`).
ALTER TABLE design_photos ADD COLUMN IF NOT EXISTS storage_key text;
ALTER TABLE design_photos ALTER COLUMN image_data DROP NOT NULL;
ALTER TABLE crm_deal_survey_photos ADD COLUMN IF NOT EXISTS storage_key text;
ALTER TABLE crm_deal_survey_photos ALTER COLUMN image_data DROP NOT NULL;
ALTER TABLE project_expense_receipts ADD COLUMN IF NOT EXISTS storage_key text;
ALTER TABLE project_expense_receipts ALTER COLUMN image_data DROP NOT NULL;
ALTER TABLE project_daily_log_photos ADD COLUMN IF NOT EXISTS storage_key text;
ALTER TABLE project_daily_log_photos ALTER COLUMN image_data DROP NOT NULL;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS logo_key text;
