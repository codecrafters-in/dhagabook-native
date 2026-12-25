-- gst-033: input tax credit reversed in a month (rule 42/43 and section 17(5)), shown as 4B on GSTR-3B.
-- Reversed credit is paid in cash in the same month, so the 6.1 cash figure picks it up.
CREATE TABLE IF NOT EXISTS itc_reversals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  rev_date date NOT NULL,
  rule text NOT NULL CHECK (rule IN ('17_5', '42', '43', 'other')),
  reason text NOT NULL DEFAULT '',
  igst numeric(14,2) NOT NULL DEFAULT 0 CHECK (igst >= 0),
  cgst numeric(14,2) NOT NULL DEFAULT 0 CHECK (cgst >= 0),
  sgst numeric(14,2) NOT NULL DEFAULT 0 CHECK (sgst >= 0),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS itc_reversals_month_idx ON itc_reversals (team_id, rev_date);
ALTER TABLE itc_reversals ENABLE ROW LEVEL SECURITY;
ALTER TABLE itc_reversals FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS itc_reversals_tenant ON itc_reversals;
CREATE POLICY itc_reversals_tenant ON itc_reversals FOR ALL USING (team_id = app_tid()) WITH CHECK (team_id = app_tid());
GRANT SELECT, INSERT, UPDATE, DELETE ON itc_reversals TO app_user;

-- gst-018 and gst-016: GST cess per line, TCS on the bill, and free-text charges (freight, packing) on an invoice or bill.
ALTER TABLE sales_lines ADD COLUMN IF NOT EXISTS cess_pct numeric(5,2) NOT NULL DEFAULT 0 CHECK (cess_pct >= 0),
  ADD COLUMN IF NOT EXISTS cess numeric(14,2) NOT NULL DEFAULT 0 CHECK (cess >= 0);
ALTER TABLE sales_docs ADD COLUMN IF NOT EXISTS cess numeric(14,2) NOT NULL DEFAULT 0 CHECK (cess >= 0),
  ADD COLUMN IF NOT EXISTS tcs_pct numeric(5,2) NOT NULL DEFAULT 0 CHECK (tcs_pct >= 0),
  ADD COLUMN IF NOT EXISTS tcs numeric(14,2) NOT NULL DEFAULT 0 CHECK (tcs >= 0),
  ADD COLUMN IF NOT EXISTS charges jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(charges) = 'array');
