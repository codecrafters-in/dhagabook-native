-- S2: CH rights, company settings, customisable masters (sizes, colours, categories, ...), numbering series.

-- CH (cash book) rights per member. Owners are treated as having both in code.
ALTER TABLE team_members ADD COLUMN ch_access boolean NOT NULL DEFAULT false, ADD COLUMN ch_manager boolean NOT NULL DEFAULT false;
CREATE POLICY members_update ON team_members FOR UPDATE USING (team_id = app_tid()) WITH CHECK (team_id = app_tid());
-- Set per request from the verified membership (see Db.tenant). Rows of the CH book use it in their policy.
CREATE FUNCTION app_ch() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT coalesce(current_setting('app.ch', true), '') = 'on' $$;
GRANT EXECUTE ON FUNCTION app_ch() TO app_user;

CREATE TABLE team_company (
  team_id uuid PRIMARY KEY REFERENCES teams(id) ON DELETE CASCADE,
  legal_name text NOT NULL DEFAULT '', gstin text NOT NULL DEFAULT '', address text NOT NULL DEFAULT '', city text NOT NULL DEFAULT '',
  state text NOT NULL DEFAULT '', pincode text NOT NULL DEFAULT '', phone text NOT NULL DEFAULT '', email text NOT NULL DEFAULT '',
  fy_start_month int NOT NULL DEFAULT 4 CHECK (fy_start_month BETWEEN 1 AND 12),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Master lists share one shape; (team_id, id) is unique so later tables can reference them with a composite FK.
CREATE TABLE sizes (
  id uuid NOT NULL DEFAULT gen_random_uuid(), team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  name text NOT NULL, sort int NOT NULL DEFAULT 0, archived boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id), UNIQUE (team_id, id));
CREATE TABLE colours (LIKE sizes INCLUDING ALL, hex text);
CREATE TABLE categories (LIKE sizes INCLUDING ALL, parent_id uuid);
CREATE TABLE units (LIKE sizes INCLUDING ALL, code text NOT NULL DEFAULT '');
CREATE TABLE godowns (LIKE sizes INCLUDING ALL, kind text NOT NULL DEFAULT 'godown' CHECK (kind IN ('godown', 'shop')), address text);
CREATE TABLE tax_rates (LIKE sizes INCLUDING ALL, rate numeric(5,2) NOT NULL CHECK (rate BETWEEN 0 AND 100));
CREATE TABLE payment_terms (LIKE sizes INCLUDING ALL, days int NOT NULL DEFAULT 0 CHECK (days >= 0));
ALTER TABLE colours ADD FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE CASCADE;
ALTER TABLE categories ADD FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE CASCADE, ADD FOREIGN KEY (team_id, parent_id) REFERENCES categories (team_id, id);
ALTER TABLE units ADD FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE CASCADE;
ALTER TABLE godowns ADD FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE CASCADE;
ALTER TABLE tax_rates ADD FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE CASCADE;
ALTER TABLE payment_terms ADD FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE CASCADE;
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['sizes','colours','categories','units','godowns','tax_rates','payment_terms'] LOOP
    EXECUTE format('CREATE UNIQUE INDEX %I ON %I (team_id, lower(name))', t || '_name_uq', t);
  END LOOP;
END $$;

-- Document numbering. One series per team, document type and book; the CH book is only visible to members with the CH right.
CREATE TABLE numbering_series (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  doc_type text NOT NULL, book text NOT NULL CHECK (book IN ('gst', 'ch')), pattern text NOT NULL,
  reset_fy boolean NOT NULL DEFAULT true, fy text NOT NULL DEFAULT '', counter int NOT NULL DEFAULT 0,
  UNIQUE (team_id, doc_type, book));

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['team_company','sizes','colours','categories','units','godowns','tax_rates','payment_terms','numbering_series'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I USING (team_id = app_tid()) WITH CHECK (team_id = app_tid())', t || '_tenant', t);
  END LOOP;
END $$;
-- CH series: replace the generic policy so a member without the CH right cannot see or touch them.
DROP POLICY numbering_series_tenant ON numbering_series;
CREATE POLICY numbering_series_tenant ON numbering_series
  USING (team_id = app_tid() AND (book = 'gst' OR app_ch()))
  WITH CHECK (team_id = app_tid() AND (book = 'gst' OR app_ch()));
