-- 1. A product can be sold without counting its stock.
ALTER TABLE products ADD COLUMN IF NOT EXISTS track_stock boolean NOT NULL DEFAULT true;
-- Whether this line moved stock when it was saved, so cancelling or correcting the bill puts back exactly what it took, also when the product's setting changed since.
ALTER TABLE sales_lines ADD COLUMN IF NOT EXISTS stocked boolean NOT NULL DEFAULT true;
-- Goods received that are not counted leave no stock document.
ALTER TABLE purchase_receipts ALTER COLUMN stock_doc_id DROP NOT NULL;

-- 2. Delete means "move to Archive". Records that other records point at keep their row and carry when, and by whom, they were
--    archived. purged_at: removed from the Archive for good; the row stays only because old bills still show its name.
CREATE OR REPLACE FUNCTION archived_stamp() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.archived_at := now();
  NEW.archived_by := nullif(current_setting('app.user_id', true), '')::uuid;
  RETURN NEW;
END $$;
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['products','product_variants','parties','accounts','pricelists','sizes','colours','categories','units','godowns','tax_rates','payment_terms','bundles','bundle_sets','option_groups','work_centers'] LOOP
    EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS archived_at timestamptz, ADD COLUMN IF NOT EXISTS archived_by uuid, ADD COLUMN IF NOT EXISTS purged_at timestamptz', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OF archived ON %I FOR EACH ROW WHEN (NEW.archived AND NOT OLD.archived) EXECUTE FUNCTION archived_stamp()', t || '_archived_stamp', t);
  END LOOP;
END $$;
-- A colour or size taken off a product by the person (not a placeholder the form hides by itself) is listed in the Archive.
ALTER TABLE product_variants ADD COLUMN IF NOT EXISTS deleted boolean NOT NULL DEFAULT false;

-- 3. A name or code in the Archive is free to use again.
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['sizes','colours','categories','units','godowns','tax_rates','payment_terms','accounts','pricelists','option_groups','bundles'] LOOP
    EXECUTE format('DROP INDEX IF EXISTS %I', t || '_name_uq');
    EXECUTE format('CREATE UNIQUE INDEX %I ON %I (team_id, lower(name)) WHERE NOT archived', t || '_name_uq', t);
  END LOOP;
END $$;
DROP INDEX products_design_uq;
CREATE UNIQUE INDEX products_design_uq ON products (team_id, lower(design_no)) WHERE NOT archived;
DROP INDEX parties_gstin_uq;
CREATE UNIQUE INDEX parties_gstin_uq ON parties (team_id, gstin) WHERE gstin <> '' AND NOT archived;
ALTER TABLE work_centers DROP CONSTRAINT IF EXISTS work_centers_team_id_name_key;
CREATE UNIQUE INDEX work_centers_name_uq ON work_centers (team_id, name) WHERE NOT archived;

-- 4. Everything else that is deleted (drafts, expenses, notes, ...) is kept here as it was, with the rows that belong to it, until it is
--    restored or removed for good.
CREATE TABLE archive_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  kind text NOT NULL, ref_id uuid NOT NULL, module text NOT NULL, book text NOT NULL DEFAULT 'gst' CHECK (book IN ('gst', 'ch')),
  title text NOT NULL, detail text NOT NULL DEFAULT '', rows jsonb NOT NULL,
  archived_by uuid, archived_at timestamptz NOT NULL DEFAULT now(), UNIQUE (team_id, id));
CREATE INDEX archive_items_idx ON archive_items (team_id, archived_at DESC);
ALTER TABLE archive_items ENABLE ROW LEVEL SECURITY; ALTER TABLE archive_items FORCE ROW LEVEL SECURITY;
CREATE POLICY archive_items_tenant ON archive_items USING (team_id = app_tid() AND (book = 'gst' OR app_ch())) WITH CHECK (team_id = app_tid() AND (book = 'gst' OR app_ch()));
GRANT SELECT, INSERT, UPDATE, DELETE ON archive_items TO app_user;
