-- gst-011: a product taxed at 0% is one of: nil rated, exempt, or outside GST. GSTR-1 table 8 and GSTR-3B 3.1(c)/(e) need the split.
ALTER TABLE products ADD COLUMN IF NOT EXISTS tax_kind text NOT NULL DEFAULT 'taxable';
DO $$ BEGIN
  ALTER TABLE products ADD CONSTRAINT products_tax_kind_chk CHECK (tax_kind IN ('taxable','nil','exempt','non_gst'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
