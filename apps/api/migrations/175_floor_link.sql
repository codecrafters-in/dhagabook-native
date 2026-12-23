-- A link to the shop floor for the workers: they choose their name, enter their PIN and see only their own work. No account, so no customers, vendors, rates or other pages.
CREATE TABLE floor_links (
  team_id uuid PRIMARY KEY REFERENCES teams(id) ON DELETE CASCADE,
  key text NOT NULL UNIQUE,
  -- stock moved by the work done through the link is written under this user
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE floor_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE floor_links FORCE ROW LEVEL SECURITY;
CREATE POLICY floor_links_read ON floor_links FOR SELECT USING (team_id = app_tid() OR key = nullif(current_setting('app.floor_key', true), ''));
CREATE POLICY floor_links_write ON floor_links FOR ALL USING (team_id = app_tid()) WITH CHECK (team_id = app_tid());
GRANT SELECT, INSERT, UPDATE, DELETE ON floor_links TO app_user;
