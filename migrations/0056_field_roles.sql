-- 0056_field_roles.sql
-- Roles de obra editables (no de sistema) para las empresas existentes. Si ya hay un rol con ese nombre,
-- se respeta tal cual.
WITH created AS (
  INSERT INTO roles (tenant_id, name, description, is_system)
  SELECT t.id, v.name, v.description, false
  FROM tenants t
  CROSS JOIN (VALUES
    ('Maestro de obra', 'Registra avance, bitácora, gastos y horas en las obras asignadas'),
    ('Supervisor', 'Supervisa las obras asignadas: aprueba horas y gestiona costos y bitácora')
  ) AS v(name, description)
  WHERE NOT EXISTS (SELECT 1 FROM roles r WHERE r.tenant_id = t.id AND lower(r.name) = lower(v.name))
  ON CONFLICT (tenant_id, name) DO NOTHING
  RETURNING id, name
)
INSERT INTO role_permissions (role_id, permission_key)
SELECT c.id, p.permission_key
FROM created c
CROSS JOIN LATERAL unnest(
  ARRAY['tenant.view', 'branches.view', 'projects.view', 'costing.view', 'schedule.view', 'schedule.progress',
        'dailylogs.view', 'timeclock.clock']
  || CASE WHEN c.name = 'Supervisor'
       THEN ARRAY['timeclock.approve', 'costing.manage', 'dailylogs.manage', 'members.view']
       ELSE ARRAY[]::text[] END
) AS p(permission_key)
ON CONFLICT (role_id, permission_key) DO NOTHING;
