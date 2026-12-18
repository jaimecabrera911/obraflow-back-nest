-- Grupos y subgrupos reutilizables (árbol con parent_id) para insumos y acabados.
CREATE TABLE IF NOT EXISTS "catalog_groups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
	"parent_id" uuid REFERENCES "catalog_groups"("id") ON DELETE RESTRICT,
	"name" text NOT NULL,
	"kind" text CHECK ("kind" IN ('insumo', 'acabado')),
	"sort_order" integer NOT NULL DEFAULT 0,
	"is_active" boolean NOT NULL DEFAULT true,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
-- Un mismo nombre no se repite entre hermanos (sin distinguir mayúsculas).
CREATE UNIQUE INDEX IF NOT EXISTS "catalog_groups_sibling_name_unique"
	ON "catalog_groups" ("tenant_id", COALESCE("parent_id", '00000000-0000-0000-0000-000000000000'::uuid), lower("name"));
CREATE INDEX IF NOT EXISTS "catalog_groups_parent_idx" ON "catalog_groups" ("tenant_id", "parent_id", "sort_order");

ALTER TABLE "catalog_items" ADD COLUMN IF NOT EXISTS "group_id" uuid REFERENCES "catalog_groups"("id") ON DELETE RESTRICT;
CREATE INDEX IF NOT EXISTS "catalog_items_group_idx" ON "catalog_items" ("tenant_id", "group_id");

-- Traslada los textos group_name / subgroup ya cargados al árbol (las columnas de texto quedan sin uso).
INSERT INTO catalog_groups (tenant_id, name, kind)
SELECT tenant_id, trim(COALESCE(group_name, 'Otros')),
       CASE WHEN min(kind) = max(kind) THEN min(kind) END
FROM catalog_items
WHERE trim(COALESCE(group_name, '')) <> '' OR trim(COALESCE(subgroup, '')) <> ''
GROUP BY tenant_id, lower(trim(COALESCE(group_name, 'Otros'))), trim(COALESCE(group_name, 'Otros'))
ON CONFLICT DO NOTHING;

INSERT INTO catalog_groups (tenant_id, parent_id, name, kind)
SELECT i.tenant_id, r.id, trim(i.subgroup),
       CASE WHEN min(i.kind) = max(i.kind) THEN min(i.kind) END
FROM catalog_items i
JOIN catalog_groups r ON r.tenant_id = i.tenant_id AND r.parent_id IS NULL
  AND lower(r.name) = lower(trim(COALESCE(i.group_name, 'Otros')))
WHERE trim(COALESCE(i.subgroup, '')) <> ''
GROUP BY i.tenant_id, r.id, trim(i.subgroup)
ON CONFLICT DO NOTHING;

UPDATE catalog_items i SET group_id = g.id
FROM catalog_groups g
LEFT JOIN catalog_groups p ON p.id = g.parent_id
WHERE i.group_id IS NULL AND g.tenant_id = i.tenant_id
  AND (
    (trim(COALESCE(i.subgroup, '')) <> '' AND g.parent_id IS NOT NULL AND lower(g.name) = lower(trim(i.subgroup))
       AND lower(p.name) = lower(trim(COALESCE(i.group_name, 'Otros'))))
    OR
    (trim(COALESCE(i.subgroup, '')) = '' AND g.parent_id IS NULL AND trim(COALESCE(i.group_name, '')) <> ''
       AND lower(g.name) = lower(trim(i.group_name)))
  );
