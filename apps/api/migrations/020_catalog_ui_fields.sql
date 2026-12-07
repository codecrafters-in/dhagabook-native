-- Catalogue UI rebuild: bigger unit, usual vendor, wholesale / lowest prices, stock alerts, extra details, photo slots,
-- category defaults, and option groups (Weave, Weight (GSM), ...) that feed the extra-detail fields.
ALTER TABLE products
  ADD COLUMN bigger_unit_name text NOT NULL DEFAULT '' CHECK (char_length(bigger_unit_name) <= 30),
  ADD COLUMN bigger_unit_qty numeric(10,2) NOT NULL DEFAULT 0 CHECK (bigger_unit_qty >= 0),
  ADD COLUMN vendor_id uuid,
  ADD COLUMN price_wholesale numeric(12,2) NOT NULL DEFAULT 0 CHECK (price_wholesale >= 0),
  ADD COLUMN price_lowest numeric(12,2) NOT NULL DEFAULT 0 CHECK (price_lowest >= 0),
  ADD COLUMN alert_below int NOT NULL DEFAULT 0 CHECK (alert_below >= 0),
  ADD COLUMN reorder_to int NOT NULL DEFAULT 0 CHECK (reorder_to >= 0),
  ADD COLUMN extra jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(extra) = 'array'),
  ADD FOREIGN KEY (team_id, vendor_id) REFERENCES parties (team_id, id);
CREATE INDEX products_vendor_idx ON products (team_id, vendor_id);

ALTER TABLE product_images ADD COLUMN slot text NOT NULL DEFAULT '' CHECK (slot IN ('', 'front', 'back', 'draped', 'label'));
CREATE UNIQUE INDEX product_images_slot_uq ON product_images (team_id, product_id, slot) WHERE slot <> '';

ALTER TABLE categories
  ADD COLUMN default_tax_rate_id uuid,
  ADD COLUMN default_hsn text NOT NULL DEFAULT '' CHECK (default_hsn ~ '^[0-9]{0,8}$'),
  ADD COLUMN show_online boolean NOT NULL DEFAULT true,
  ADD FOREIGN KEY (team_id, default_tax_rate_id) REFERENCES tax_rates (team_id, id);

CREATE TABLE option_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  name text NOT NULL, hint text NOT NULL DEFAULT '', sort int NOT NULL DEFAULT 0, archived boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (team_id, id));
CREATE UNIQUE INDEX option_groups_name_uq ON option_groups (team_id, lower(name));
CREATE TABLE option_values (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  group_id uuid NOT NULL, name text NOT NULL, sort int NOT NULL DEFAULT 0, UNIQUE (team_id, id),
  FOREIGN KEY (team_id, group_id) REFERENCES option_groups (team_id, id) ON DELETE CASCADE);
CREATE UNIQUE INDEX option_values_name_uq ON option_values (team_id, group_id, lower(name));

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['option_groups','option_values'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I USING (team_id = app_tid()) WITH CHECK (team_id = app_tid())', t || '_tenant', t);
  END LOOP;
END $$;
