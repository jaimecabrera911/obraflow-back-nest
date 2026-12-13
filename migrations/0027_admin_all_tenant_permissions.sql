-- Otorga al rol de sistema admin todos los permisos del TENANT (incluido tenant.manage).
INSERT INTO role_permissions (role_id, permission_key)
SELECT r.id, 'tenant.manage'
FROM roles r
WHERE r.is_system = true AND r.name = 'admin'
ON CONFLICT (role_id, permission_key) DO NOTHING;
