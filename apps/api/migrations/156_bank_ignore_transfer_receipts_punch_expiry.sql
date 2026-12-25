-- Bank lines can be ignored (not a real entry, e.g. a test deposit); the bank list hides them and Restore brings them back.
ALTER TABLE bank_entries ADD COLUMN IF NOT EXISTS ignored_at timestamptz;

-- A transfer can arrive in parts: one row per line and part received. The transfer is received when every line is in.
CREATE TABLE IF NOT EXISTS stock_transfer_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  transfer_doc_id uuid NOT NULL, receive_doc_id uuid NOT NULL, variant_id uuid NOT NULL, qty numeric(14,3) NOT NULL CHECK (qty > 0),
  created_by uuid, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY (team_id, transfer_doc_id) REFERENCES stock_docs (team_id, id), FOREIGN KEY (team_id, receive_doc_id) REFERENCES stock_docs (team_id, id),
  FOREIGN KEY (team_id, variant_id) REFERENCES product_variants (team_id, id));
CREATE INDEX IF NOT EXISTS stock_transfer_receipts_idx ON stock_transfer_receipts (team_id, transfer_doc_id);
ALTER TABLE stock_transfer_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_transfer_receipts FORCE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'stock_transfer_receipts' AND policyname = 'stock_transfer_receipts_tenant') THEN
    CREATE POLICY stock_transfer_receipts_tenant ON stock_transfer_receipts USING (team_id = app_tid()) WITH CHECK (team_id = app_tid());
  END IF;
END $$;

-- The shop attendance link can end on a date (NULL = no end).
ALTER TABLE punch_links ADD COLUMN IF NOT EXISTS expires_at timestamptz;

-- True when the match itself created the payment or expense (so Undo match removes it again); false when it only linked an existing one.
ALTER TABLE bank_entries ADD COLUMN IF NOT EXISTS created_match boolean NOT NULL DEFAULT false;
