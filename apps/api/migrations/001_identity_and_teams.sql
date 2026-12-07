-- Identity (users, sessions, OTP) is not team data. Teams, members and invites are protected by RLS.
-- Context set per request by the API: app.user_id, app.team_id (membership verified), app.user_email (verified emails only).

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  name text NOT NULL,
  password_hash text NOT NULL,
  email_verified_at timestamptz,
  failed_logins int NOT NULL DEFAULT 0,
  locked_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_key ON users (lower(email));

CREATE TABLE refresh_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  family_id uuid NOT NULL,
  token_hash text NOT NULL UNIQUE,
  device text,
  active_team_id uuid,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX refresh_sessions_user_idx ON refresh_sessions (user_id) WHERE revoked_at IS NULL;

CREATE TABLE otp_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  purpose text NOT NULL CHECK (purpose IN ('login', 'verify_email', 'reset_password')),
  code_hash text NOT NULL,
  attempts int NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX otp_codes_lookup_idx ON otp_codes (lower(email), purpose, created_at DESC);

CREATE TABLE teams (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  owner_id uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE team_members (
  team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('owner', 'manager', 'salesperson', 'accountant', 'staff')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (team_id, user_id)
);
CREATE INDEX team_members_user_idx ON team_members (user_id);

CREATE TABLE team_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  email text NOT NULL,
  role text NOT NULL CHECK (role IN ('manager', 'salesperson', 'accountant', 'staff')),
  token_hash text NOT NULL UNIQUE,
  invited_by uuid NOT NULL REFERENCES users(id),
  expires_at timestamptz NOT NULL,
  accepted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX team_invites_team_idx ON team_invites (team_id);
CREATE INDEX team_invites_email_idx ON team_invites (lower(email));

-- Helpers. Empty or missing settings become NULL, so every comparison is false: fail closed.
CREATE FUNCTION app_uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.user_id', true), '')::uuid $$;
CREATE FUNCTION app_tid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.team_id', true), '')::uuid $$;
CREATE FUNCTION app_email() RETURNS text LANGUAGE sql STABLE AS $$ SELECT lower(nullif(current_setting('app.user_email', true), '')) $$;

-- teams: visible to its members; anyone may create a team they own.
ALTER TABLE teams ENABLE ROW LEVEL SECURITY; ALTER TABLE teams FORCE ROW LEVEL SECURITY;
CREATE POLICY teams_select ON teams FOR SELECT USING (
  id = app_tid() OR owner_id = app_uid() OR id IN (SELECT team_id FROM team_members WHERE user_id = app_uid()));
CREATE POLICY teams_insert ON teams FOR INSERT WITH CHECK (owner_id = app_uid());
CREATE POLICY teams_update ON teams FOR UPDATE USING (id = app_tid()) WITH CHECK (id = app_tid());

-- team_members: you see your own memberships and the members of the active team.
-- Insert: into the active team, or yourself into a team you own (creating it) or were invited to (verified email).
ALTER TABLE team_members ENABLE ROW LEVEL SECURITY; ALTER TABLE team_members FORCE ROW LEVEL SECURITY;
CREATE POLICY members_select ON team_members FOR SELECT USING (user_id = app_uid() OR team_id = app_tid());
CREATE POLICY members_insert ON team_members FOR INSERT WITH CHECK (
  team_id = app_tid()
  OR (user_id = app_uid() AND (
        EXISTS (SELECT 1 FROM teams t WHERE t.id = team_members.team_id AND t.owner_id = app_uid())
     OR EXISTS (SELECT 1 FROM team_invites i WHERE i.team_id = team_members.team_id AND lower(i.email) = app_email()
                AND i.accepted_at IS NULL AND i.expires_at > now() AND i.role = team_members.role))));
CREATE POLICY members_delete ON team_members FOR DELETE USING (team_id = app_tid() OR user_id = app_uid());

-- team_invites: the active team manages them; the invited (verified) email can read and accept its own.
ALTER TABLE team_invites ENABLE ROW LEVEL SECURITY; ALTER TABLE team_invites FORCE ROW LEVEL SECURITY;
CREATE POLICY invites_select ON team_invites FOR SELECT USING (team_id = app_tid() OR lower(email) = app_email());
CREATE POLICY invites_insert ON team_invites FOR INSERT WITH CHECK (team_id = app_tid());
CREATE POLICY invites_update ON team_invites FOR UPDATE USING (team_id = app_tid() OR lower(email) = app_email())
  WITH CHECK (team_id = app_tid() OR lower(email) = app_email());
CREATE POLICY invites_delete ON team_invites FOR DELETE USING (team_id = app_tid());

-- Grants for the API role (default privileges also apply to tables created later by app_owner).
GRANT EXECUTE ON FUNCTION app_uid(), app_tid(), app_email() TO app_user;
