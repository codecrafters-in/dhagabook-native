-- e-way bill the Odoo way: one bill per invoice, made pending from the invoice and finished on its own form. Additive only; RLS stays as in 090.
ALTER TABLE eway_bills
  ADD COLUMN IF NOT EXISTS doc_type text NOT NULL DEFAULT 'INV' CHECK (doc_type IN ('INV','BIL')),
  ADD COLUMN IF NOT EXISTS sub_type int NOT NULL DEFAULT 1 CHECK (sub_type IN (1,3,9)),
  ADD COLUMN IF NOT EXISTS eway_date date,
  ADD COLUMN IF NOT EXISTS ship_from jsonb,
  ADD COLUMN IF NOT EXISTS ship_to jsonb,
  ADD COLUMN IF NOT EXISTS vehicle_type text NOT NULL DEFAULT 'R' CHECK (vehicle_type IN ('R','O')),
  ADD COLUMN IF NOT EXISTS trans_doc_no text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS trans_doc_date date,
  ADD COLUMN IF NOT EXISTS cancel_reason int CHECK (cancel_reason BETWEEN 1 AND 4),
  ADD COLUMN IF NOT EXISTS cancel_remarks text NOT NULL DEFAULT '';
-- One live e-way bill per invoice. Skipped (the service still enforces it) if older rows already break the rule, so the migration never fails or edits data.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM eway_bills WHERE status <> 'cancelled' GROUP BY team_id, doc_id HAVING count(*) > 1) THEN
    CREATE UNIQUE INDEX IF NOT EXISTS eway_bills_one_live_uq ON eway_bills (team_id, doc_id) WHERE status <> 'cancelled';
  END IF;
END $$;
