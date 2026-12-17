-- Dispatch details editable after issue, a usual godown per party.
ALTER TABLE parties ADD COLUMN IF NOT EXISTS godown_id uuid REFERENCES godowns (id) ON DELETE SET NULL;
ALTER TABLE sales_docs ADD COLUMN IF NOT EXISTS vehicle_no text NOT NULL DEFAULT '';
ALTER TABLE sales_docs ADD COLUMN IF NOT EXISTS dispatched_on date;

-- More than one address or contact person per party (ship-to branches, purchase manager, accounts person).
CREATE TABLE IF NOT EXISTS party_places (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE, party_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('address','contact')), label text NOT NULL DEFAULT '', contact_name text NOT NULL DEFAULT '', phone text NOT NULL DEFAULT '',
  address text NOT NULL DEFAULT '', city text NOT NULL DEFAULT '', pincode text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (team_id, id), FOREIGN KEY (team_id, party_id) REFERENCES parties (team_id, id) ON DELETE CASCADE);
CREATE INDEX IF NOT EXISTS party_places_party_idx ON party_places (team_id, party_id);
ALTER TABLE party_places ENABLE ROW LEVEL SECURITY;
ALTER TABLE party_places FORCE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'party_places' AND policyname = 'party_places_tenant') THEN
    CREATE POLICY party_places_tenant ON party_places USING (team_id = app_tid()) WITH CHECK (team_id = app_tid());
  END IF;
END $$;
