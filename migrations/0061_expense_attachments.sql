-- 0061_expense_attachments.sql
-- Adjuntos adicionales del gasto (imagen o PDF) y nombre original de cada archivo subido.
ALTER TABLE project_expense_receipts ADD COLUMN IF NOT EXISTS file_name text;
ALTER TABLE project_expenses ADD COLUMN IF NOT EXISTS attachment_receipt_ids uuid[] NOT NULL DEFAULT '{}';
