-- A set can have custom pieces that are not products (no stock, only a name, quantity and price). A bundle can have its own price.
ALTER TABLE bundle_set_pieces DROP CONSTRAINT bundle_set_pieces_pkey;
ALTER TABLE bundle_set_pieces ADD COLUMN id uuid NOT NULL DEFAULT gen_random_uuid(), ADD COLUMN name text NOT NULL DEFAULT '';
ALTER TABLE bundle_set_pieces ADD PRIMARY KEY (id);
ALTER TABLE bundle_set_pieces ALTER COLUMN product_id DROP NOT NULL;
ALTER TABLE bundle_set_pieces ADD CHECK (product_id IS NOT NULL OR name <> '');
CREATE UNIQUE INDEX bundle_set_pieces_product_uq ON bundle_set_pieces (set_id, product_id) WHERE product_id IS NOT NULL;
ALTER TABLE bundles ADD COLUMN price numeric(12,2), ADD COLUMN extra jsonb NOT NULL DEFAULT '[]'::jsonb;
