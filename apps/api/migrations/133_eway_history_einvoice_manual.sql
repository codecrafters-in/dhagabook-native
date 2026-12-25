-- e-way bill: Part B (vehicle) changes and validity extensions after the bill is generated are kept as a dated history.
-- e-invoice: the owner uploads the JSON on the portal and types back the IRN, acknowledgement number and date, so the date is kept too. Additive and idempotent.
CREATE TABLE IF NOT EXISTS eway_bill_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE, eway_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('part_b','extend')),
  vehicle_no text NOT NULL DEFAULT '', reason int NOT NULL DEFAULT 0, remarks text NOT NULL DEFAULT '', from_place text NOT NULL DEFAULT '', distance_km int NOT NULL DEFAULT 0,
  valid_till timestamptz, created_by uuid, created_at timestamptz NOT NULL DEFAULT clock_timestamp(), UNIQUE (team_id, id),
  FOREIGN KEY (team_id, eway_id) REFERENCES eway_bills (team_id, id) ON DELETE CASCADE);
CREATE INDEX IF NOT EXISTS eway_bill_events_idx ON eway_bill_events (team_id, eway_id, created_at);
ALTER TABLE eway_bill_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE eway_bill_events FORCE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'eway_bill_events' AND policyname = 'eway_bill_events_tenant') THEN
    CREATE POLICY eway_bill_events_tenant ON eway_bill_events USING (team_id = app_tid()) WITH CHECK (team_id = app_tid());
  END IF;
END $$;
ALTER TABLE einvoice_requests ADD COLUMN IF NOT EXISTS ack_date date;
ALTER TABLE team_members ADD COLUMN IF NOT EXISTS last_used_at timestamptz;
