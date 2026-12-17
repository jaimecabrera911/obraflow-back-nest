-- Área organizacional del miembro dentro de cada empresa (independiente del rol/permisos).
ALTER TABLE memberships
  ADD COLUMN IF NOT EXISTS area varchar(20)
    CHECK (area IN ('administrativa', 'ventas', 'mano_de_obra'));

CREATE INDEX IF NOT EXISTS memberships_tenant_area_idx
  ON memberships (tenant_id, area)
  WHERE area IS NOT NULL;

ALTER TABLE invitations
  ADD COLUMN IF NOT EXISTS area varchar(20)
    CHECK (area IN ('administrativa', 'ventas', 'mano_de_obra'));

-- Relleno inicial: propietarios y administradores del sistema quedan en el área administrativa.
UPDATE memberships m
SET area = 'administrativa'
FROM roles r
WHERE r.id = m.role_id AND r.is_system = true AND r.name IN ('owner', 'admin') AND m.area IS NULL;
