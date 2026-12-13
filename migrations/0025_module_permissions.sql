-- Si existen las tablas normalizadas permission_modules / permissions (esquema heredado),
-- registra los nuevos módulos y permisos y asegura que role_permissions.permission_id se rellene automáticamente.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'permission_modules'
  ) THEN
    INSERT INTO permission_modules (id, slug, name, description, is_active, scope)
    SELECT gen_random_uuid(), m.slug, m.name, m.description, true, m.scope
    FROM (
      VALUES
        ('designs', 'Diseños', 'Propuestas de diseño y galería de avances', 'TENANT'),
        ('catalog', 'Catálogo', 'Catálogo de partidas, insumos y precios', 'TENANT'),
        ('budgets', 'Presupuestos', 'Presupuestos detallados y márgenes', 'TENANT'),
        ('costing', 'Costos', 'Gastos de obra, recibos y análisis de costos', 'TENANT'),
        ('schedule', 'Cronograma', 'Tareas, Kanban y Gantt de obra', 'TENANT'),
        ('dailylogs', 'Bitácora', 'Bitácora diaria de obra y reportes', 'TENANT')
    ) AS m(slug, name, description, scope)
    WHERE NOT EXISTS (
      SELECT 1 FROM permission_modules pm WHERE pm.slug = m.slug
    );
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'permissions'
  ) THEN
    INSERT INTO permissions (id, module_id, key, description, is_active)
    SELECT gen_random_uuid(), pm.id, p.key, p.description, true
    FROM (
      VALUES
        ('crm', 'crm.surveys.view', 'Ver visitas técnicas y levantamientos'),
        ('crm', 'crm.surveys.manage', 'Crear, editar y gestionar visitas técnicas'),
        ('designs', 'designs.view', 'Ver propuestas de diseño y sus fotos'),
        ('designs', 'designs.manage', 'Crear, editar y gestionar diseños y fotos'),
        ('catalog', 'catalog.view', 'Ver el catálogo de partidas e insumos'),
        ('catalog', 'catalog.manage', 'Crear, editar y eliminar ítems del catálogo'),
        ('budgets', 'budgets.view', 'Ver presupuestos detallados de obra'),
        ('budgets', 'budgets.manage', 'Crear, editar y gestionar presupuestos y márgenes'),
        ('budgets', 'budgets.margins.view', 'Ver márgenes comerciales, costos internos y utilidad'),
        ('costing', 'costing.view', 'Ver análisis de costos y registrar gastos de obra'),
        ('costing', 'costing.manage', 'Gestionar capítulos, gastos, comprobantes y órdenes de cambio'),
        ('schedule', 'schedule.view', 'Ver cronograma de obra y comentar tareas'),
        ('schedule', 'schedule.manage', 'Crear, editar, mover y eliminar tareas del cronograma'),
        ('dailylogs', 'dailylogs.view', 'Ver y registrar entradas y fotos de bitácora diaria'),
        ('dailylogs', 'dailylogs.manage', 'Eliminar entradas de bitácora diaria')
    ) AS p(module_slug, key, description)
    JOIN permission_modules pm ON pm.slug = p.module_slug
    ON CONFLICT (key) DO NOTHING;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'role_permissions' AND column_name = 'permission_id'
  ) THEN
    CREATE OR REPLACE FUNCTION fill_role_permission_id() RETURNS trigger AS $fn$
    BEGIN
      IF NEW.permission_id IS NULL THEN
        SELECT id INTO NEW.permission_id FROM permissions WHERE key = NEW.permission_key;
      END IF;
      RETURN NEW;
    END;
    $fn$ LANGUAGE plpgsql;

    DROP TRIGGER IF EXISTS trg_fill_role_permission_id ON role_permissions;
    CREATE TRIGGER trg_fill_role_permission_id
      BEFORE INSERT OR UPDATE ON role_permissions
      FOR EACH ROW
      EXECUTE FUNCTION fill_role_permission_id();
  END IF;
END $$;

-- Agrega permisos granulares por módulo a los roles de sistema existentes (owner, admin, member).
INSERT INTO role_permissions (role_id, permission_key)
SELECT r.id, p.key
FROM roles r
CROSS JOIN (
  VALUES
    ('crm.surveys.view'),
    ('crm.surveys.manage'),
    ('designs.view'),
    ('designs.manage'),
    ('catalog.view'),
    ('catalog.manage'),
    ('budgets.view'),
    ('budgets.manage'),
    ('costing.view'),
    ('costing.manage'),
    ('schedule.view'),
    ('schedule.manage'),
    ('dailylogs.view'),
    ('dailylogs.manage')
) AS p(key)
WHERE r.is_system = true AND r.name IN ('owner', 'admin')
ON CONFLICT (role_id, permission_key) DO NOTHING;

INSERT INTO role_permissions (role_id, permission_key)
SELECT r.id, p.key
FROM roles r
CROSS JOIN (
  VALUES
    ('crm.surveys.view'),
    ('designs.view'),
    ('catalog.view'),
    ('budgets.view'),
    ('costing.view'),
    ('schedule.view'),
    ('dailylogs.view')
) AS p(key)
WHERE r.is_system = true AND r.name = 'member'
ON CONFLICT (role_id, permission_key) DO NOTHING;
