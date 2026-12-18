-- Módulo propio "suppliers" en el esquema heredado; mueve allí los permisos registrados en 0040 bajo "costing".
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'permission_modules') THEN
    INSERT INTO permission_modules (id, slug, name, description, is_active, scope)
    SELECT gen_random_uuid(), 'suppliers', 'Proveedores', 'Directorio de proveedores y sus ofertas', true, 'TENANT'
    WHERE NOT EXISTS (SELECT 1 FROM permission_modules WHERE slug = 'suppliers');

    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'permissions') THEN
      UPDATE permissions
      SET module_id = (SELECT id FROM permission_modules WHERE slug = 'suppliers')
      WHERE key IN ('suppliers.view', 'suppliers.manage');
    END IF;
  END IF;
END $$;
