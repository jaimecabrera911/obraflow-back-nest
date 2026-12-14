-- Reemplaza tipo_documento_enum por la tabla document_type y referencia users.tipo_documento.
CREATE TABLE IF NOT EXISTS document_type (
  code varchar(20) PRIMARY KEY,
  name varchar(80) NOT NULL,
  is_active boolean NOT NULL DEFAULT true
);

INSERT INTO document_type (code, name, is_active)
VALUES
  ('CC', 'Cédula de Ciudadanía', true),
  ('CE', 'Cédula de Extranjería', true),
  ('NIT', 'NIT', true),
  ('PASAPORTE', 'Pasaporte', true),
  ('TI', 'Tarjeta de Identidad', true)
ON CONFLICT (code) DO NOTHING;

ALTER TABLE users
  ALTER COLUMN tipo_documento TYPE varchar(20) USING tipo_documento::text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'users_tipo_documento_fkey'
  ) THEN
    ALTER TABLE users
      ADD CONSTRAINT users_tipo_documento_fkey
      FOREIGN KEY (tipo_documento) REFERENCES document_type(code)
      ON UPDATE CASCADE ON DELETE RESTRICT;
  END IF;
END $$;

DROP TYPE IF EXISTS tipo_documento_enum;
