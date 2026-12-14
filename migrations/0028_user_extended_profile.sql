-- Extiende users con perfil completo, documento/teléfono para login y soporte para usuarios sin correo.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'tipo_documento_enum') THEN
    CREATE TYPE tipo_documento_enum AS ENUM ('CC', 'CE', 'NIT', 'PASAPORTE', 'TI');
  END IF;
END $$;

ALTER TABLE users
  ALTER COLUMN email DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS primer_nombre varchar(60),
  ADD COLUMN IF NOT EXISTS segundo_nombre varchar(60),
  ADD COLUMN IF NOT EXISTS primer_apellido varchar(60),
  ADD COLUMN IF NOT EXISTS segundo_apellido varchar(60),
  ADD COLUMN IF NOT EXISTS tipo_documento tipo_documento_enum,
  ADD COLUMN IF NOT EXISTS numero_documento varchar(30),
  ADD COLUMN IF NOT EXISTS razon_social varchar(150),
  ADD COLUMN IF NOT EXISTS telefono varchar(30),
  ADD COLUMN IF NOT EXISTS matricula_profesional varchar(80),
  ADD COLUMN IF NOT EXISTS especialidad varchar(120),
  ADD COLUMN IF NOT EXISTS departamento_id varchar(64),
  ADD COLUMN IF NOT EXISTS ciudad_id varchar(64),
  ADD COLUMN IF NOT EXISTS direccion varchar(200),
  ADD COLUMN IF NOT EXISTS firma_url text,
  ADD COLUMN IF NOT EXISTS activo boolean NOT NULL DEFAULT true;

CREATE UNIQUE INDEX IF NOT EXISTS users_numero_documento_unique
  ON users (numero_documento)
  WHERE numero_documento IS NOT NULL AND numero_documento <> '';

CREATE UNIQUE INDEX IF NOT EXISTS users_telefono_unique
  ON users (telefono)
  WHERE telefono IS NOT NULL AND telefono <> '';
