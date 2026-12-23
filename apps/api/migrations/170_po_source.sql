-- A purchase order can be made by itself for materials a production order or a job work is short of.
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS source_kind text;
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS source_id uuid;
CREATE INDEX IF NOT EXISTS purchase_orders_source_idx ON purchase_orders (team_id, source_kind, source_id) WHERE source_id IS NOT NULL;
