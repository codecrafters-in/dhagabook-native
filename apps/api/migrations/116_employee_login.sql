-- An employee can have a login (role 'employee') and punch in/out and take breaks; every punch is one event.
ALTER TABLE employees ADD COLUMN user_id uuid REFERENCES users(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX employees_user_key ON employees (team_id, user_id) WHERE user_id IS NOT NULL;
ALTER TABLE team_members DROP CONSTRAINT IF EXISTS team_members_role_check;
ALTER TABLE team_members ADD CONSTRAINT team_members_role_check CHECK (role IN ('owner','manager','salesperson','accountant','staff','employee'));
CREATE TABLE attendance_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL,
  day date NOT NULL,
  kind text NOT NULL CHECK (kind IN ('in','break_start','break_end','out')),
  at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (team_id, employee_id) REFERENCES employees (team_id, id) ON DELETE CASCADE
);
CREATE INDEX attendance_events_idx ON attendance_events (team_id, employee_id, day, at);
ALTER TABLE attendance_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE attendance_events FORCE ROW LEVEL SECURITY;
CREATE POLICY attendance_events_tenant ON attendance_events USING (team_id = app_tid()) WITH CHECK (team_id = app_tid());
GRANT SELECT, INSERT, UPDATE, DELETE ON attendance_events TO app_user;
