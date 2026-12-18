-- A set is several pieces (kurta, bottom, dupatta...), each with a quantity per set. A bundle item can now name its own design.
ALTER TABLE bundle_items ADD COLUMN product_id uuid;
ALTER TABLE bundle_items ADD FOREIGN KEY (team_id, product_id) REFERENCES products (team_id, id);
DROP INDEX IF EXISTS bundle_items_uq;
CREATE UNIQUE INDEX bundle_items_uq ON bundle_items (bundle_id, coalesce(product_id, '00000000-0000-0000-0000-000000000000'::uuid), size_id, coalesce(colour_id, '00000000-0000-0000-0000-000000000000'::uuid));
CREATE TABLE bundle_set_pieces (
  team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE, set_id uuid NOT NULL, product_id uuid NOT NULL,
  qty int NOT NULL CHECK (qty BETWEEN 1 AND 100), price numeric(12,2) NOT NULL DEFAULT 0, sort int NOT NULL DEFAULT 0,
  PRIMARY KEY (set_id, product_id),
  FOREIGN KEY (team_id, set_id) REFERENCES bundle_sets (team_id, id) ON DELETE CASCADE,
  FOREIGN KEY (team_id, product_id) REFERENCES products (team_id, id));
ALTER TABLE bundle_set_pieces ENABLE ROW LEVEL SECURITY; ALTER TABLE bundle_set_pieces FORCE ROW LEVEL SECURITY;
CREATE POLICY bundle_set_pieces_tenant ON bundle_set_pieces USING (team_id = app_tid()) WITH CHECK (team_id = app_tid());
-- Sets made with the first version had one design: it becomes their one piece.
INSERT INTO bundle_set_pieces (team_id, set_id, product_id, qty) SELECT team_id, id, product_id, 1 FROM bundle_sets;
