-- S5: stock ledger (append-only moves), derived levels per godown, bundles (a design's pieces packed together).
ALTER TABLE team_company ADD COLUMN allow_negative_stock boolean NOT NULL DEFAULT false;

CREATE TABLE bundles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  product_id uuid NOT NULL, colour_id uuid, name text NOT NULL, archived boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (team_id, id),
  FOREIGN KEY (team_id, product_id) REFERENCES products (team_id, id),
  FOREIGN KEY (team_id, colour_id) REFERENCES colours (team_id, id));
CREATE UNIQUE INDEX bundles_name_uq ON bundles (team_id, lower(name));
CREATE TABLE bundle_items (
  team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE, bundle_id uuid NOT NULL, size_id uuid NOT NULL, qty int NOT NULL CHECK (qty > 0 AND qty <= 1000),
  PRIMARY KEY (bundle_id, size_id),
  FOREIGN KEY (team_id, bundle_id) REFERENCES bundles (team_id, id) ON DELETE CASCADE,
  FOREIGN KEY (team_id, size_id) REFERENCES sizes (team_id, id));

CREATE TABLE stock_docs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('adjust','transfer','count','make','open')),
  from_godown_id uuid, to_godown_id uuid, note text NOT NULL DEFAULT '', created_by uuid, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (team_id, id),
  FOREIGN KEY (team_id, from_godown_id) REFERENCES godowns (team_id, id),
  FOREIGN KEY (team_id, to_godown_id) REFERENCES godowns (team_id, id));
CREATE INDEX stock_docs_list_idx ON stock_docs (team_id, created_at DESC, id DESC);

CREATE TABLE stock_moves (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE, doc_id uuid NOT NULL,
  variant_id uuid, bundle_id uuid, godown_id uuid NOT NULL, qty int NOT NULL, expected int, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (num_nonnulls(variant_id, bundle_id) = 1),
  FOREIGN KEY (team_id, doc_id) REFERENCES stock_docs (team_id, id),
  FOREIGN KEY (team_id, variant_id) REFERENCES product_variants (team_id, id),
  FOREIGN KEY (team_id, bundle_id) REFERENCES bundles (team_id, id),
  FOREIGN KEY (team_id, godown_id) REFERENCES godowns (team_id, id));
CREATE INDEX stock_moves_variant_idx ON stock_moves (team_id, variant_id, created_at DESC);
CREATE INDEX stock_moves_doc_idx ON stock_moves (team_id, doc_id);

-- Levels are changed only together with a move, in the same transaction (see StockService).
CREATE TABLE stock_levels (
  team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE, variant_id uuid NOT NULL, godown_id uuid NOT NULL, qty int NOT NULL,
  PRIMARY KEY (team_id, variant_id, godown_id),
  FOREIGN KEY (team_id, variant_id) REFERENCES product_variants (team_id, id),
  FOREIGN KEY (team_id, godown_id) REFERENCES godowns (team_id, id));
CREATE INDEX stock_levels_godown_idx ON stock_levels (team_id, godown_id);
CREATE TABLE bundle_levels (
  team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE, bundle_id uuid NOT NULL, godown_id uuid NOT NULL, qty int NOT NULL,
  PRIMARY KEY (team_id, bundle_id, godown_id),
  FOREIGN KEY (team_id, bundle_id) REFERENCES bundles (team_id, id),
  FOREIGN KEY (team_id, godown_id) REFERENCES godowns (team_id, id));

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['bundles','bundle_items','stock_docs','stock_moves','stock_levels','bundle_levels'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I USING (team_id = app_tid()) WITH CHECK (team_id = app_tid())', t || '_tenant', t);
  END LOOP;
END $$;

-- The ledger is append-only: no update or delete, even for the API role.
CREATE FUNCTION stock_ledger_immutable() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'stock movements cannot be changed or deleted'; END $$;
CREATE TRIGGER stock_moves_immutable BEFORE UPDATE OR DELETE ON stock_moves FOR EACH ROW WHEN (pg_trigger_depth() = 0) EXECUTE FUNCTION stock_ledger_immutable();
CREATE TRIGGER stock_docs_immutable BEFORE UPDATE OR DELETE ON stock_docs FOR EACH ROW WHEN (pg_trigger_depth() = 0) EXECUTE FUNCTION stock_ledger_immutable();
