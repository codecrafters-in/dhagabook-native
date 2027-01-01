-- Until which day a company has paid (empty: not paid). Whether that matters at all is the server setting PAID_FROM.
ALTER TABLE teams ADD COLUMN IF NOT EXISTS paid_until date;

-- Every change to it: who, when and why. Only the platform admin page reads and writes this, never a company.
CREATE TABLE IF NOT EXISTS plan_changes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  paid_before date,
  paid_until date,
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS plan_changes_team_idx ON plan_changes (team_id, created_at DESC);

-- app.admin is set by the API for the people in ADMIN_EMAILS, for one transaction. It opens the list of companies and their
-- members' count, nothing inside a company.
CREATE OR REPLACE FUNCTION app_admin() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT coalesce(current_setting('app.admin', true), '') = 'on' $$;
GRANT EXECUTE ON FUNCTION app_admin() TO app_user;
DROP POLICY IF EXISTS teams_admin_select ON teams;
CREATE POLICY teams_admin_select ON teams FOR SELECT USING (app_admin());
DROP POLICY IF EXISTS teams_admin_update ON teams;
CREATE POLICY teams_admin_update ON teams FOR UPDATE USING (app_admin()) WITH CHECK (app_admin());
DROP POLICY IF EXISTS members_admin_select ON team_members;
CREATE POLICY members_admin_select ON team_members FOR SELECT USING (app_admin());
ALTER TABLE plan_changes ENABLE ROW LEVEL SECURITY; ALTER TABLE plan_changes FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS plan_changes_admin ON plan_changes;
CREATE POLICY plan_changes_admin ON plan_changes FOR ALL USING (app_admin()) WITH CHECK (app_admin());
GRANT SELECT, INSERT ON plan_changes TO app_user;
