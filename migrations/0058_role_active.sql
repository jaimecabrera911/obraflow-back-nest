-- 0058_role_active.sql
-- Un rol desactivado conserva sus permisos guardados, pero sus miembros no reciben ninguno hasta reactivarlo.
ALTER TABLE roles ADD COLUMN IF NOT EXISTS active boolean NOT NULL DEFAULT true;
