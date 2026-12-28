-- Roles a company makes itself: a name and, per part of the app, how much it may do ({"sales":"edit","stock":"view"}).
-- A member or invite with such a role has role = 'custom' and points at it. Code that does not know 'custom' gives it no rights at all.
CREATE TABLE team_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  name text NOT NULL,
  access jsonb NOT NULL,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (team_id, id)
);
CREATE UNIQUE INDEX team_roles_name_key ON team_roles (team_id, lower(name));
ALTER TABLE team_roles ENABLE ROW LEVEL SECURITY; ALTER TABLE team_roles FORCE ROW LEVEL SECURITY;
-- Read: the active team's roles, and those of any team you belong to (your own role is read before the team becomes active).
CREATE POLICY team_roles_select ON team_roles FOR SELECT USING (team_id = app_tid()
  OR EXISTS (SELECT 1 FROM team_members m WHERE m.team_id = team_roles.team_id AND m.user_id = app_uid()));
CREATE POLICY team_roles_insert ON team_roles FOR INSERT WITH CHECK (team_id = app_tid());
CREATE POLICY team_roles_update ON team_roles FOR UPDATE USING (team_id = app_tid()) WITH CHECK (team_id = app_tid());
CREATE POLICY team_roles_delete ON team_roles FOR DELETE USING (team_id = app_tid());
GRANT SELECT, INSERT, UPDATE, DELETE ON team_roles TO app_user;

ALTER TABLE team_members ADD COLUMN role_id uuid;
ALTER TABLE team_members ADD CONSTRAINT team_members_role_fk FOREIGN KEY (team_id, role_id) REFERENCES team_roles (team_id, id);
ALTER TABLE team_members DROP CONSTRAINT team_members_role_check;
ALTER TABLE team_members ADD CONSTRAINT team_members_role_check CHECK (role IN ('owner','manager','salesperson','accountant','staff','employee','custom') AND (role = 'custom') = (role_id IS NOT NULL));

ALTER TABLE team_invites ADD COLUMN role_id uuid;
ALTER TABLE team_invites ADD CONSTRAINT team_invites_role_fk FOREIGN KEY (team_id, role_id) REFERENCES team_roles (team_id, id) ON DELETE SET NULL (role_id);
ALTER TABLE team_invites DROP CONSTRAINT team_invites_role_check;
ALTER TABLE team_invites ADD CONSTRAINT team_invites_role_check CHECK (role IN ('manager','salesperson','accountant','staff','custom'));

-- Someone who accepts an invite gets exactly the role it names, own roles included.
DROP POLICY members_insert ON team_members;
CREATE POLICY members_insert ON team_members FOR INSERT WITH CHECK (
  team_id = app_tid()
  OR (user_id = app_uid() AND (
        EXISTS (SELECT 1 FROM teams t WHERE t.id = team_members.team_id AND t.owner_id = app_uid())
     OR EXISTS (SELECT 1 FROM team_invites i WHERE i.team_id = team_members.team_id AND lower(i.email) = app_email()
                AND i.accepted_at IS NULL AND i.expires_at > now() AND i.role = team_members.role AND i.role_id IS NOT DISTINCT FROM team_members.role_id))));
