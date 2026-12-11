CREATE TABLE IF NOT EXISTS "departments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"name" text NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS "cities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"department_id" uuid NOT NULL REFERENCES "departments"("id") ON DELETE RESTRICT,
	"name" text NOT NULL,
	UNIQUE ("department_id", "name")
);

ALTER TABLE "crm_clients" ADD COLUMN IF NOT EXISTS "department_id" uuid REFERENCES "departments"("id") ON DELETE SET NULL;
ALTER TABLE "crm_clients" ADD COLUMN IF NOT EXISTS "city_id" uuid REFERENCES "cities"("id") ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS "crm_clients_department_idx" ON "crm_clients" ("department_id");
CREATE INDEX IF NOT EXISTS "crm_clients_city_idx" ON "crm_clients" ("city_id");
CREATE INDEX IF NOT EXISTS "cities_department_idx" ON "cities" ("department_id", "name");

INSERT INTO "departments" ("name") VALUES
	('Amazonas'), ('Antioquia'), ('Arauca'), ('Atlántico'), ('Bolívar'), ('Boyacá'), ('Caldas'), ('Caquetá'),
	('Casanare'), ('Cauca'), ('Cesar'), ('Chocó'), ('Córdoba'), ('Cundinamarca'), ('Guainía'), ('Guaviare'),
	('Huila'), ('La Guajira'), ('Magdalena'), ('Meta'), ('Nariño'), ('Norte de Santander'), ('Putumayo'),
	('Quindío'), ('Risaralda'), ('San Andrés y Providencia'), ('Santander'), ('Sucre'), ('Tolima'), ('Valle del Cauca'),
	('Vaupés'), ('Vichada'), ('Bogotá D.C.')
ON CONFLICT ("name") DO NOTHING;

INSERT INTO "cities" ("department_id", "name")
SELECT d.id, v.city
FROM (VALUES
	('Amazonas', 'Leticia'), ('Antioquia', 'Medellín'), ('Arauca', 'Arauca'), ('Atlántico', 'Barranquilla'),
	('Bolívar', 'Cartagena'), ('Boyacá', 'Tunja'), ('Caldas', 'Manizales'), ('Caquetá', 'Florencia'),
	('Casanare', 'Yopal'), ('Cauca', 'Popayán'), ('Cesar', 'Valledupar'), ('Chocó', 'Quibdó'),
	('Córdoba', 'Montería'), ('Cundinamarca', 'Soacha'), ('Cundinamarca', 'Zipaquirá'), ('Guainía', 'Inírida'),
	('Guaviare', 'San José del Guaviare'), ('Huila', 'Neiva'), ('La Guajira', 'Riohacha'), ('Magdalena', 'Santa Marta'),
	('Meta', 'Villavicencio'), ('Nariño', 'Pasto'), ('Norte de Santander', 'Cúcuta'), ('Putumayo', 'Mocoa'),
	('Quindío', 'Armenia'), ('Risaralda', 'Pereira'), ('San Andrés y Providencia', 'San Andrés'),
	('Santander', 'Bucaramanga'), ('Sucre', 'Sincelejo'), ('Tolima', 'Ibagué'), ('Valle del Cauca', 'Cali'),
	('Valle del Cauca', 'Buenaventura'), ('Vaupés', 'Mitú'), ('Vichada', 'Puerto Carreño'), ('Bogotá D.C.', 'Bogotá D.C.')
) AS v(department, city)
INNER JOIN "departments" d ON d.name = v.department
ON CONFLICT ("department_id", "name") DO NOTHING;
