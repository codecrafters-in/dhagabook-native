-- Double-tap guard: the same entry (expense, transfer, stock change) posted twice within a few seconds is refused once.
-- One short row per (company, fingerprint); old rows are deleted by the guard itself.
CREATE TABLE IF NOT EXISTS request_dedupe (
  team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (team_id, key)
);
ALTER TABLE request_dedupe ENABLE ROW LEVEL SECURITY;
ALTER TABLE request_dedupe FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS request_dedupe_tenant ON request_dedupe;
CREATE POLICY request_dedupe_tenant ON request_dedupe FOR ALL USING (team_id = app_tid()) WITH CHECK (team_id = app_tid());
GRANT SELECT, INSERT, UPDATE, DELETE ON request_dedupe TO app_user;
