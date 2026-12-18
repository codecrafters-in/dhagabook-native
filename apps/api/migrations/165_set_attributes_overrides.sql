-- A set keeps the colours and sizes it was made with, and can swap one piece for another in one colour/size.
ALTER TABLE bundle_sets ADD COLUMN colour_ids uuid[] NOT NULL DEFAULT '{}', ADD COLUMN size_ids uuid[] NOT NULL DEFAULT '{}';
CREATE TABLE bundle_set_overrides (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  set_id uuid NOT NULL, colour_id uuid, size_id uuid NOT NULL, piece_product_id uuid NOT NULL, use_product_id uuid NOT NULL,
  FOREIGN KEY (team_id, set_id) REFERENCES bundle_sets (team_id, id) ON DELETE CASCADE,
  FOREIGN KEY (team_id, colour_id) REFERENCES colours (team_id, id),
  FOREIGN KEY (team_id, size_id) REFERENCES sizes (team_id, id),
  FOREIGN KEY (team_id, piece_product_id) REFERENCES products (team_id, id),
  FOREIGN KEY (team_id, use_product_id) REFERENCES products (team_id, id));
CREATE UNIQUE INDEX bundle_set_overrides_uq ON bundle_set_overrides (set_id, coalesce(colour_id, '00000000-0000-0000-0000-000000000000'::uuid), size_id, piece_product_id);
ALTER TABLE bundle_set_overrides ENABLE ROW LEVEL SECURITY; ALTER TABLE bundle_set_overrides FORCE ROW LEVEL SECURITY;
CREATE POLICY bundle_set_overrides_tenant ON bundle_set_overrides USING (team_id = app_tid()) WITH CHECK (team_id = app_tid());
