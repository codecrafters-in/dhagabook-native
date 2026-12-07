-- S3: products (designs), size x colour variants, images, price lists, EAN-13 counter.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  design_no text NOT NULL, name text NOT NULL, description text NOT NULL DEFAULT '',
  category_id uuid, tax_rate_id uuid, unit_id uuid,
  hsn text NOT NULL DEFAULT '', mrp numeric(12,2) NOT NULL DEFAULT 0 CHECK (mrp >= 0), cost numeric(12,2) NOT NULL DEFAULT 0 CHECK (cost >= 0),
  archived boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (team_id, id),
  FOREIGN KEY (team_id, category_id) REFERENCES categories (team_id, id),
  FOREIGN KEY (team_id, tax_rate_id) REFERENCES tax_rates (team_id, id),
  FOREIGN KEY (team_id, unit_id) REFERENCES units (team_id, id));
CREATE UNIQUE INDEX products_design_uq ON products (team_id, lower(design_no));
CREATE INDEX products_list_idx ON products (team_id, created_at DESC, id DESC);
CREATE INDEX products_category_idx ON products (team_id, category_id);
CREATE INDEX products_design_trgm ON products USING gin (design_no gin_trgm_ops);
CREATE INDEX products_name_trgm ON products USING gin (name gin_trgm_ops);

CREATE TABLE product_variants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  product_id uuid NOT NULL, size_id uuid NOT NULL, colour_id uuid,
  sku text NOT NULL, ean13 text NOT NULL CHECK (ean13 ~ '^[0-9]{13}$'), mrp numeric(12,2) CHECK (mrp >= 0),
  archived boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (team_id, id),
  FOREIGN KEY (team_id, product_id) REFERENCES products (team_id, id) ON DELETE CASCADE,
  FOREIGN KEY (team_id, size_id) REFERENCES sizes (team_id, id),
  FOREIGN KEY (team_id, colour_id) REFERENCES colours (team_id, id));
CREATE UNIQUE INDEX variants_sku_uq ON product_variants (team_id, lower(sku));
CREATE UNIQUE INDEX variants_ean_uq ON product_variants (team_id, ean13);
CREATE UNIQUE INDEX variants_combo_uq ON product_variants (team_id, product_id, size_id, colour_id) NULLS NOT DISTINCT;
CREATE INDEX variants_colour_idx ON product_variants (team_id, colour_id);

-- Images are processed on upload (WebP large + thumbnail + tiny placeholder). Test phase: bytes live in Postgres.
-- A signed public URL may read one image: the API sets app.image_id after checking the signature.
CREATE FUNCTION app_image_id() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.image_id', true), '')::uuid $$;
GRANT EXECUTE ON FUNCTION app_image_id() TO app_user;
CREATE TABLE product_images (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  product_id uuid NOT NULL, position int NOT NULL DEFAULT 0, width int NOT NULL, height int NOT NULL,
  large bytea NOT NULL, thumb bytea NOT NULL, lqip text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (team_id, id),
  FOREIGN KEY (team_id, product_id) REFERENCES products (team_id, id) ON DELETE CASCADE);
CREATE INDEX product_images_product_idx ON product_images (team_id, product_id, position);

CREATE TABLE pricelists (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  name text NOT NULL, price_code text NOT NULL DEFAULT '', archived boolean NOT NULL DEFAULT false, UNIQUE (team_id, id));
CREATE UNIQUE INDEX pricelists_name_uq ON pricelists (team_id, lower(name));
CREATE TABLE pricelist_items (
  team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE, pricelist_id uuid NOT NULL, product_id uuid NOT NULL,
  price numeric(12,2) NOT NULL CHECK (price >= 0), PRIMARY KEY (team_id, pricelist_id, product_id),
  FOREIGN KEY (team_id, pricelist_id) REFERENCES pricelists (team_id, id) ON DELETE CASCADE,
  FOREIGN KEY (team_id, product_id) REFERENCES products (team_id, id) ON DELETE CASCADE);

-- In-store EAN-13: "2" + 11-digit running number + check digit. One counter per team, advanced atomically.
CREATE TABLE ean_counters (team_id uuid PRIMARY KEY REFERENCES teams(id) ON DELETE CASCADE, n bigint NOT NULL DEFAULT 0);

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['products','product_variants','pricelists','pricelist_items','ean_counters'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I USING (team_id = app_tid()) WITH CHECK (team_id = app_tid())', t || '_tenant', t);
  END LOOP;
  ALTER TABLE product_images ENABLE ROW LEVEL SECURITY; ALTER TABLE product_images FORCE ROW LEVEL SECURITY;
END $$;
CREATE POLICY product_images_tenant ON product_images USING (team_id = app_tid()) WITH CHECK (team_id = app_tid());
CREATE POLICY product_images_public_read ON product_images FOR SELECT USING (id = app_image_id());
