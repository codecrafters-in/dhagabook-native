-- Work centers (cutting, dyeing, stitching), the steps of a bill of materials, and the work orders a production order gets from them.
CREATE TABLE work_centers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  name text NOT NULL, note text NOT NULL DEFAULT '', archived boolean NOT NULL DEFAULT false,
  created_by uuid, created_at timestamptz NOT NULL DEFAULT clock_timestamp(), UNIQUE (team_id, id), UNIQUE (team_id, name));
ALTER TABLE employees ADD COLUMN IF NOT EXISTS work_center_id uuid;
ALTER TABLE employees ADD CONSTRAINT employees_work_center_fk FOREIGN KEY (team_id, work_center_id) REFERENCES work_centers (team_id, id) ON DELETE SET NULL (work_center_id);
ALTER TABLE boms ADD COLUMN IF NOT EXISTS operations jsonb NOT NULL DEFAULT '[]'::jsonb;
CREATE TABLE work_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  plan_id uuid NOT NULL, seq int NOT NULL, name text NOT NULL, work_center_id uuid, minutes numeric(8,1) NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'ready', 'in_progress', 'done')),
  started_at timestamptz, done_at timestamptz, done_by uuid, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (team_id, id), FOREIGN KEY (team_id, plan_id) REFERENCES production_plans (team_id, id) ON DELETE CASCADE,
  FOREIGN KEY (team_id, work_center_id) REFERENCES work_centers (team_id, id) ON DELETE SET NULL (work_center_id));
CREATE INDEX work_orders_plan_idx ON work_orders (team_id, plan_id, seq);
CREATE INDEX work_orders_center_idx ON work_orders (team_id, work_center_id, status);
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['work_centers','work_orders'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t); EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO app_user', t);
    EXECUTE format('CREATE POLICY %I ON %I USING (team_id = app_tid()) WITH CHECK (team_id = app_tid())', t || '_tenant', t);
  END LOOP;
END $$;
