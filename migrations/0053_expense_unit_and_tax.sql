ALTER TABLE "project_expenses" ADD COLUMN IF NOT EXISTS "quantity" double precision DEFAULT 1 NOT NULL;
ALTER TABLE "project_expenses" ADD COLUMN IF NOT EXISTS "unit" text DEFAULT 'un' NOT NULL;
ALTER TABLE "project_expenses" ADD COLUMN IF NOT EXISTS "unit_price" double precision DEFAULT 0 NOT NULL;
ALTER TABLE "project_expenses" ADD COLUMN IF NOT EXISTS "tax_percentage" double precision DEFAULT 0 NOT NULL;

UPDATE "project_expenses"
SET "unit_price" = "amount"
WHERE "unit_price" = 0 AND "amount" > 0;
