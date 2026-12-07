-- CRM: leads and follow-ups.
CREATE TABLE leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE, name text NOT NULL, phone text NOT NULL DEFAULT '', source text NOT NULL DEFAULT '',
  interest text NOT NULL DEFAULT '', stage text NOT NULL DEFAULT 'new' CHECK (stage IN ('new','contacted','quote','won','lost')), owner_name text NOT NULL DEFAULT '', note text NOT NULL DEFAULT '',
  created_by uuid, created_at timestamptz NOT NULL DEFAULT clock_timestamp(), UNIQUE (team_id, id));
CREATE TABLE followups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE, party_name text NOT NULL, lead_id uuid, due_at timestamptz NOT NULL, about text NOT NULL DEFAULT '',
  owner_name text NOT NULL DEFAULT '', kind text NOT NULL DEFAULT 'call' CHECK (kind IN ('call','reminder')), done boolean NOT NULL DEFAULT false,
  created_by uuid, created_at timestamptz NOT NULL DEFAULT clock_timestamp(), UNIQUE (team_id, id), FOREIGN KEY (team_id, lead_id) REFERENCES leads (team_id, id));
CREATE INDEX followups_due_idx ON followups (team_id, due_at);
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['leads','followups'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t); EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I USING (team_id = app_tid()) WITH CHECK (team_id = app_tid())', t || '_tenant', t);
  END LOOP;
END $$;
