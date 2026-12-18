-- Tipo de cliente: persona (nombres y apellidos) o empresa (razón social = name).
-- Los clientes existentes quedan como persona sin nombres separados; `name` sigue siendo el nombre a mostrar.
ALTER TABLE crm_clients
  ADD COLUMN IF NOT EXISTS client_type text NOT NULL DEFAULT 'person',
  ADD COLUMN IF NOT EXISTS first_name text,
  ADD COLUMN IF NOT EXISTS last_name text;
ALTER TABLE crm_clients
  ADD CONSTRAINT crm_clients_client_type_check CHECK (client_type IN ('person', 'company'));
