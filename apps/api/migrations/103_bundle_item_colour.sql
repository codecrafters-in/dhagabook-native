-- A bundle can now be "one colour, all sizes" (bundles.colour_id) or "one size, all colours" (each item names its colour).
ALTER TABLE bundle_items ADD COLUMN colour_id uuid;
ALTER TABLE bundle_items ADD FOREIGN KEY (team_id, colour_id) REFERENCES colours (team_id, id);
ALTER TABLE bundle_items DROP CONSTRAINT bundle_items_pkey;
CREATE UNIQUE INDEX bundle_items_uq ON bundle_items (bundle_id, size_id, coalesce(colour_id, '00000000-0000-0000-0000-000000000000'::uuid));
