-- Every bundle has its own barcode, and an order's packed pieces can be sealed into a package with one barcode.
ALTER TABLE bundles ADD COLUMN code text GENERATED ALWAYS AS ('BN-' || upper(substr(replace(id::text, '-', ''), 1, 8))) STORED;
CREATE UNIQUE INDEX bundles_code_uq ON bundles (team_id, code);

CREATE TABLE sales_packages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE, doc_id uuid NOT NULL, code text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (team_id, id),
  FOREIGN KEY (team_id, doc_id) REFERENCES sales_docs (team_id, id) ON DELETE CASCADE);
CREATE UNIQUE INDEX sales_packages_code_uq ON sales_packages (team_id, code);
CREATE INDEX sales_packages_doc_idx ON sales_packages (team_id, doc_id);
CREATE TABLE sales_package_items (
  team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE, package_id uuid NOT NULL, variant_id uuid NOT NULL, qty int NOT NULL CHECK (qty > 0),
  PRIMARY KEY (package_id, variant_id),
  FOREIGN KEY (team_id, package_id) REFERENCES sales_packages (team_id, id) ON DELETE CASCADE,
  FOREIGN KEY (team_id, variant_id) REFERENCES product_variants (team_id, id));

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['sales_packages','sales_package_items'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I USING (team_id = app_tid()) WITH CHECK (team_id = app_tid())', t || '_tenant', t);
  END LOOP;
END $$;
