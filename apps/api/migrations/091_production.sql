-- Production: job work, bills of materials, production plans.
CREATE TABLE job_works (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE, number text NOT NULL, party_id uuid NOT NULL,
  work_type text NOT NULL, sent_m numeric(12,2) NOT NULL CHECK (sent_m > 0), received_m numeric(12,2) NOT NULL DEFAULT 0 CHECK (received_m >= 0), due_date date, note text NOT NULL DEFAULT '',
  created_by uuid, created_at timestamptz NOT NULL DEFAULT clock_timestamp(), UNIQUE (team_id, id), UNIQUE (team_id, number),
  FOREIGN KEY (team_id, party_id) REFERENCES parties (team_id, id));
CREATE TABLE boms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE, name text NOT NULL, output_qty numeric(12,2) NOT NULL DEFAULT 1 CHECK (output_qty > 0),
  unit text NOT NULL DEFAULT 'pcs', lines jsonb NOT NULL DEFAULT '[]', note text NOT NULL DEFAULT '', active boolean NOT NULL DEFAULT true,
  created_by uuid, created_at timestamptz NOT NULL DEFAULT clock_timestamp(), UNIQUE (team_id, id));
CREATE TABLE production_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE, number text NOT NULL, item text NOT NULL, bom_id uuid,
  qty numeric(12,2) NOT NULL CHECK (qty > 0), start_date date, due_date date, status text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','in_progress','done','cancelled')), note text NOT NULL DEFAULT '',
  created_by uuid, created_at timestamptz NOT NULL DEFAULT clock_timestamp(), UNIQUE (team_id, id), UNIQUE (team_id, number),
  FOREIGN KEY (team_id, bom_id) REFERENCES boms (team_id, id));
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['job_works','boms','production_plans'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t); EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I USING (team_id = app_tid()) WITH CHECK (team_id = app_tid())', t || '_tenant', t);
  END LOOP;
END $$;
