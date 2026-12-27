-- 0060_supplier_trade_name.sql
-- Nombre comercial del proveedor, opcional. `name` sigue siendo la razón social.
ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS trade_name text;
