-- HR: employees, attendance, leave, payroll.
CREATE TABLE employees (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE, name text NOT NULL, role text NOT NULL DEFAULT '', place text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '', joined_on date, basic numeric(12,2) NOT NULL DEFAULT 0 CHECK (basic >= 0), advance numeric(12,2) NOT NULL DEFAULT 0 CHECK (advance >= 0), active boolean NOT NULL DEFAULT true,
  created_by uuid, created_at timestamptz NOT NULL DEFAULT clock_timestamp(), UNIQUE (team_id, id));
CREATE TABLE attendance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE, employee_id uuid NOT NULL, day date NOT NULL, mark text NOT NULL CHECK (mark IN ('P','L','W','A')),
  UNIQUE (team_id, employee_id, day), FOREIGN KEY (team_id, employee_id) REFERENCES employees (team_id, id));
CREATE TABLE leave_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE, employee_id uuid NOT NULL, type text NOT NULL DEFAULT 'casual' CHECK (type IN ('casual','sick','earned','unpaid')),
  from_date date NOT NULL, to_date date NOT NULL, days int NOT NULL CHECK (days > 0), reason text NOT NULL DEFAULT '', status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  decided_by uuid, created_by uuid, created_at timestamptz NOT NULL DEFAULT clock_timestamp(), UNIQUE (team_id, id), CHECK (to_date >= from_date),
  FOREIGN KEY (team_id, employee_id) REFERENCES employees (team_id, id));
CREATE TABLE payroll_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE, employee_id uuid NOT NULL, month text NOT NULL CHECK (month ~ '^\d{4}-\d{2}$'),
  basic numeric(12,2) NOT NULL, days_paid int NOT NULL, advance numeric(12,2) NOT NULL DEFAULT 0, net_pay numeric(12,2) NOT NULL, paid_on date, created_by uuid,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(), UNIQUE (team_id, id), UNIQUE (team_id, employee_id, month),
  FOREIGN KEY (team_id, employee_id) REFERENCES employees (team_id, id));
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['employees','attendance','leave_requests','payroll_entries'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t); EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I USING (team_id = app_tid()) WITH CHECK (team_id = app_tid())', t || '_tenant', t);
  END LOOP;
END $$;
