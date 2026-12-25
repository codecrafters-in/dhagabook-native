-- A production order can be made for a sales order: the goods that were short when the order was taken.
ALTER TABLE production_plans ADD COLUMN IF NOT EXISTS sales_order_id uuid;
ALTER TABLE production_plans ADD CONSTRAINT production_plans_sales_order_fk FOREIGN KEY (team_id, sales_order_id) REFERENCES sales_docs (team_id, id) ON DELETE SET NULL (sales_order_id);
CREATE INDEX IF NOT EXISTS production_plans_order_idx ON production_plans (team_id, sales_order_id) WHERE sales_order_id IS NOT NULL;
