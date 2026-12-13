-- Agrega el permiso de visualización de márgenes financieros a los roles de sistema owner y admin.
INSERT INTO role_permissions (role_id, permission_key)
SELECT r.id, 'budgets.margins.view'
FROM roles r
WHERE r.is_system = true AND r.name IN ('owner', 'admin')
ON CONFLICT (role_id, permission_key) DO NOTHING;
