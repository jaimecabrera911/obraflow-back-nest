-- Tipo de documento del cliente (el número va en tax_id, único entre clientes activos del tenant).
ALTER TABLE crm_clients ADD COLUMN IF NOT EXISTS document_type text;
ALTER TABLE crm_clients
  ADD CONSTRAINT crm_clients_document_type_check CHECK (document_type IS NULL OR document_type IN ('CC', 'CE', 'NIT', 'PA', 'OTRO'));
