-- Foto opcional de evidencia al marcar entrada/salida (clave en el almacenamiento de archivos).
ALTER TABLE time_entries ADD COLUMN IF NOT EXISTS in_photo_key text, ADD COLUMN IF NOT EXISTS out_photo_key text;
