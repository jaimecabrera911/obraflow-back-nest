-- Reloj de horas: costo por hora por miembro y registros de entrada/salida por obra.
ALTER TABLE memberships ADD COLUMN IF NOT EXISTS hourly_cost numeric(14,2) CHECK (hourly_cost IS NULL OR hourly_cost >= 0);

CREATE TABLE IF NOT EXISTS time_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  clock_in_at timestamptz NOT NULL,
  clock_out_at timestamptz,
  server_in_at timestamptz NOT NULL DEFAULT now(),
  server_out_at timestamptz,
  in_lat double precision, in_lng double precision,
  out_lat double precision, out_lng double precision,
  break_minutes integer NOT NULL DEFAULT 0 CHECK (break_minutes >= 0),
  note text,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'pending', 'approved')),
  flags text[] NOT NULL DEFAULT '{}',
  hourly_cost_snapshot numeric(14,2),
  approved_by uuid REFERENCES users(id) ON DELETE SET NULL,
  approved_at timestamptz,
  adjusted_by uuid REFERENCES users(id) ON DELETE SET NULL,
  adjusted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (clock_out_at IS NULL OR clock_out_at > clock_in_at)
);
-- Un solo turno abierto por persona y tenant.
CREATE UNIQUE INDEX IF NOT EXISTS time_entries_one_open_idx ON time_entries (tenant_id, user_id) WHERE clock_out_at IS NULL;
CREATE INDEX IF NOT EXISTS time_entries_project_idx ON time_entries (tenant_id, project_id, clock_in_at);
CREATE INDEX IF NOT EXISTS time_entries_user_idx ON time_entries (tenant_id, user_id, clock_in_at);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'permissions') THEN
    INSERT INTO permissions (id, module_id, key, description, is_active)
    SELECT gen_random_uuid(), pm.id, p.key, p.description, true
    FROM (VALUES
      ('projects', 'timeclock.clock', 'Marcar entrada y salida en las obras asignadas'),
      ('projects', 'timeclock.approve', 'Revisar, corregir y aprobar horas de las obras'),
      ('projects', 'timeclock.costs.view', 'Ver y editar costos por hora y el costo de mano de obra')
    ) AS p(module_slug, key, description)
    JOIN permission_modules pm ON pm.slug = p.module_slug
    ON CONFLICT (key) DO NOTHING;
  END IF;
END $$;

INSERT INTO role_permissions (role_id, permission_key)
SELECT r.id, p.key
FROM roles r CROSS JOIN (VALUES ('timeclock.clock'), ('timeclock.approve'), ('timeclock.costs.view')) AS p(key)
WHERE r.is_system = true AND r.name IN ('owner', 'admin')
ON CONFLICT (role_id, permission_key) DO NOTHING;

INSERT INTO role_permissions (role_id, permission_key)
SELECT r.id, 'timeclock.clock' FROM roles r WHERE r.is_system = true AND r.name = 'member'
ON CONFLICT (role_id, permission_key) DO NOTHING;
