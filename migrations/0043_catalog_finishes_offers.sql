-- Catálogo unificado de insumos y acabados: tipo, agrupación, especificación y muestra de color.
ALTER TABLE "catalog_items" ADD COLUMN IF NOT EXISTS "kind" text NOT NULL DEFAULT 'insumo';
DO $$
BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'catalog_items_kind_check') THEN
		ALTER TABLE "catalog_items" ADD CONSTRAINT "catalog_items_kind_check" CHECK ("kind" IN ('insumo', 'acabado'));
	END IF;
END $$;
ALTER TABLE "catalog_items" ADD COLUMN IF NOT EXISTS "group_name" text;
ALTER TABLE "catalog_items" ADD COLUMN IF NOT EXISTS "subgroup" text;
ALTER TABLE "catalog_items" ADD COLUMN IF NOT EXISTS "brand" text;
ALTER TABLE "catalog_items" ADD COLUMN IF NOT EXISTS "color" text;
ALTER TABLE "catalog_items" ADD COLUMN IF NOT EXISTS "finish" text;
ALTER TABLE "catalog_items" ADD COLUMN IF NOT EXISTS "swatch_hex" text;
CREATE INDEX IF NOT EXISTS "catalog_items_kind_idx" ON "catalog_items" ("tenant_id", "kind", "group_name");

-- Comparativa de proveedores: pedido mínimo y disponibilidad por oferta.
ALTER TABLE "supplier_offerings" ADD COLUMN IF NOT EXISTS "min_order_qty" integer;
ALTER TABLE "supplier_offerings" ADD COLUMN IF NOT EXISTS "availability" text NOT NULL DEFAULT 'on_request';
ALTER TABLE "supplier_offerings" ADD COLUMN IF NOT EXISTS "stock_quantity" integer;
DO $$
BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'supplier_offerings_availability_check') THEN
		ALTER TABLE "supplier_offerings" ADD CONSTRAINT "supplier_offerings_availability_check" CHECK ("availability" IN ('in_stock', 'on_request', 'out_of_stock'));
	END IF;
END $$;
