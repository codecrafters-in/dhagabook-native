-- A set is a design with a bundle rule: making the set makes its bundles (one colour with all sizes, or one size with all colours) in one go.
CREATE TABLE bundle_sets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  product_id uuid NOT NULL, name text NOT NULL, rule text NOT NULL CHECK (rule IN ('per_colour', 'per_size', 'none')),
  qty_each int NOT NULL CHECK (qty_each BETWEEN 1 AND 1000), archived boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (team_id, id),
  FOREIGN KEY (team_id, product_id) REFERENCES products (team_id, id));
CREATE UNIQUE INDEX bundle_sets_name_uq ON bundle_sets (team_id, lower(name)) WHERE NOT archived;
ALTER TABLE bundle_sets ENABLE ROW LEVEL SECURITY; ALTER TABLE bundle_sets FORCE ROW LEVEL SECURITY;
CREATE POLICY bundle_sets_tenant ON bundle_sets USING (team_id = app_tid()) WITH CHECK (team_id = app_tid());
ALTER TABLE bundles ADD COLUMN set_id uuid;
ALTER TABLE bundles ADD FOREIGN KEY (team_id, set_id) REFERENCES bundle_sets (team_id, id);
