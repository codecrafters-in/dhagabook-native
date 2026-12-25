-- sales-006: a credit note can be for goods returned, or only for a price (rate difference) or discount: no goods move and no quantity is credited.
ALTER TABLE sales_docs ADD COLUMN IF NOT EXISTS note_type text NOT NULL DEFAULT 'return';
DO $$ BEGIN
  ALTER TABLE sales_docs ADD CONSTRAINT sales_docs_note_type_chk CHECK (note_type IN ('return','rate_difference','discount','debit'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- gst-027: money paid to the government (challan) reduces the GST payable shown on the Ledger.
CREATE TABLE IF NOT EXISTS gst_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  pay_date date NOT NULL, amount numeric(14,2) NOT NULL CHECK (amount > 0), challan text NOT NULL DEFAULT '', note text NOT NULL DEFAULT '',
  created_by uuid, created_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE INDEX IF NOT EXISTS gst_payments_idx ON gst_payments (team_id, pay_date DESC);
ALTER TABLE gst_payments ENABLE ROW LEVEL SECURITY; ALTER TABLE gst_payments FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS gst_payments_tenant ON gst_payments;
CREATE POLICY gst_payments_tenant ON gst_payments USING (team_id = app_tid()) WITH CHECK (team_id = app_tid());
GRANT SELECT, INSERT, UPDATE, DELETE ON gst_payments TO app_user;

-- gst-012 / gst-018: kind of supply on an invoice (SEZ, export, deemed export) and reverse charge on a vendor bill.
ALTER TABLE sales_docs ADD COLUMN IF NOT EXISTS supply_type text NOT NULL DEFAULT 'regular';
DO $$ BEGIN
  ALTER TABLE sales_docs ADD CONSTRAINT sales_docs_supply_type_chk CHECK (supply_type IN ('regular','sez_with_tax','sez_without_tax','export_with_tax','export_without_tax','deemed_export'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
ALTER TABLE sales_docs ADD COLUMN IF NOT EXISTS reverse_charge boolean NOT NULL DEFAULT false;

-- gst-020: price-based GST slab on a product (for example apparel: 5% up to Rs 2,500 a piece, 18% above). Applied on the net unit price after discount.
ALTER TABLE products ADD COLUMN IF NOT EXISTS slab_limit numeric(14,2), ADD COLUMN IF NOT EXISTS slab_pct numeric(5,2);

-- data-029: sign-in and public-link request counters shared by every server instance (a per-instance counter lets an attacker spread guesses across instances).
CREATE TABLE IF NOT EXISTS rate_hits (
  key text NOT NULL, bucket bigint NOT NULL, n integer NOT NULL DEFAULT 0, PRIMARY KEY (key, bucket));
GRANT SELECT, INSERT, UPDATE, DELETE ON rate_hits TO app_user;

-- data-004: commission is earned on receipts only (the commission ledger has no billing basis); rows still marked billing are set to payment so every screen agrees.
UPDATE parties SET commission_basis = 'payment' WHERE commission_basis <> 'payment';

-- sales-046: a follow-up can point at the customer record, not only at a typed name.
ALTER TABLE followups ADD COLUMN IF NOT EXISTS party_id uuid;
