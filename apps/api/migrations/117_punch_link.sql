-- A shop-wide attendance link: employees pick their name, enter a PIN and take a selfie. No account needed.
ALTER TABLE employees ADD COLUMN pin_hash text, ADD COLUMN pin_failed int NOT NULL DEFAULT 0, ADD COLUMN pin_locked_until timestamptz;
ALTER TABLE attendance_events ADD COLUMN photo bytea, ADD COLUMN source text NOT NULL DEFAULT 'login';
CREATE TABLE punch_links (
  team_id uuid PRIMARY KEY REFERENCES teams(id) ON DELETE CASCADE,
  key text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE punch_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE punch_links FORCE ROW LEVEL SECURITY;
-- the team manages its link; the public page may read the one row whose key it holds (it has nothing else to go on)
CREATE POLICY punch_links_read ON punch_links FOR SELECT USING (team_id = app_tid() OR key = nullif(current_setting('app.punch_key', true), ''));
CREATE POLICY punch_links_write ON punch_links FOR ALL USING (team_id = app_tid()) WITH CHECK (team_id = app_tid());
GRANT SELECT, INSERT, UPDATE, DELETE ON punch_links TO app_user;
