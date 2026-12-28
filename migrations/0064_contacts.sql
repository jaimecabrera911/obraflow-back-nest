-- 0064_contacts.sql
-- Varias personas de contacto, con dirección, para clientes y proveedores.

ALTER TABLE crm_contacts ADD COLUMN IF NOT EXISTS address text;

CREATE TABLE IF NOT EXISTS supplier_contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_id uuid NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  name text NOT NULL,
  job_title text,
  email citext,
  phone text,
  address text,
  is_primary boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS supplier_contacts_supplier_idx ON supplier_contacts (supplier_id);
CREATE UNIQUE INDEX IF NOT EXISTS supplier_contacts_primary_unique ON supplier_contacts (supplier_id) WHERE is_primary;
