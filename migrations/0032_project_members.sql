-- Asignación de personas a obras. Quien no tenga projects.view_all solo ve las obras donde está asignado.
CREATE TABLE IF NOT EXISTS project_members (
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, user_id)
);
CREATE INDEX IF NOT EXISTS project_members_user_idx ON project_members (tenant_id, user_id);

-- Esquema heredado con tablas de permisos normalizadas (role_permissions.permission_id es NOT NULL).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'permissions') THEN
    INSERT INTO permissions (id, module_id, key, description, is_active)
    SELECT gen_random_uuid(), pm.id, p.key, p.description, true
    FROM (VALUES
      ('projects', 'projects.view_all', 'Ver todas las obras (sin este permiso solo se ven las asignadas)'),
      ('projects', 'projects.manage', 'Asignar personas a las obras y gestionar su equipo')
    ) AS p(module_slug, key, description)
    JOIN permission_modules pm ON pm.slug = p.module_slug
    ON CONFLICT (key) DO NOTHING;
  END IF;
END $$;

-- owner y admin: todo.
INSERT INTO role_permissions (role_id, permission_key)
SELECT r.id, p.key
FROM roles r CROSS JOIN (VALUES ('projects.view_all'), ('projects.manage')) AS p(key)
WHERE r.is_system = true AND r.name IN ('owner', 'admin')
ON CONFLICT (role_id, permission_key) DO NOTHING;

-- Roles personalizados que ya veían obras conservan esa visibilidad (el admin la retira de los roles de campo).
-- El rol de sistema "member" pasa a ver solo sus obras asignadas.
INSERT INTO role_permissions (role_id, permission_key)
SELECT rp.role_id, 'projects.view_all'
FROM role_permissions rp JOIN roles r ON r.id = rp.role_id
WHERE rp.permission_key = 'projects.view' AND NOT (r.is_system = true AND r.name = 'member')
ON CONFLICT (role_id, permission_key) DO NOTHING;
