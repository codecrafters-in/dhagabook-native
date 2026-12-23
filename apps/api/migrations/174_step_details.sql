-- A step can be given to one person, and carries what to take care of: written instructions and files (photo or PDF).
ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS assigned_id uuid, ADD COLUMN IF NOT EXISTS instructions text NOT NULL DEFAULT '', ADD COLUMN IF NOT EXISTS files jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE work_orders ADD CONSTRAINT work_orders_assigned_fk FOREIGN KEY (team_id, assigned_id) REFERENCES employees (team_id, id) ON DELETE SET NULL (assigned_id);
ALTER TABLE attachments DROP CONSTRAINT IF EXISTS attachments_kind_check;
ALTER TABLE attachments ADD CONSTRAINT attachments_kind_check CHECK (kind IN ('sales_doc','party','expense','employee','payment','purchase_order','step'));
