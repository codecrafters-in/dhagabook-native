-- e-Invoice and e-Way bill records. IRN / e-way numbers need a GSP provider, so rows stay queued or draft until one is connected.
CREATE TABLE einvoice_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE, doc_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','done','failed','cancelled')),
  irn text NOT NULL DEFAULT '', ack_no text NOT NULL DEFAULT '', error text NOT NULL DEFAULT '', requested_by uuid,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(), UNIQUE (team_id, id), UNIQUE (team_id, doc_id),
  FOREIGN KEY (team_id, doc_id) REFERENCES sales_docs (team_id, id));
CREATE TABLE eway_bills (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE, doc_id uuid NOT NULL, transporter_id uuid,
  bill_no text NOT NULL DEFAULT '', status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','done','cancelled')),
  mode text NOT NULL DEFAULT 'road' CHECK (mode IN ('road','rail','air','ship')), vehicle_no text NOT NULL DEFAULT '', distance_km int NOT NULL DEFAULT 0 CHECK (distance_km >= 0),
  from_place text NOT NULL DEFAULT '', to_place text NOT NULL DEFAULT '', valid_till timestamptz, created_by uuid,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(), UNIQUE (team_id, id),
  FOREIGN KEY (team_id, doc_id) REFERENCES sales_docs (team_id, id),
  FOREIGN KEY (team_id, transporter_id) REFERENCES parties (team_id, id));
CREATE INDEX eway_bills_list_idx ON eway_bills (team_id, created_at DESC);
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['einvoice_requests','eway_bills'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t); EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I USING (team_id = app_tid()) WITH CHECK (team_id = app_tid())', t || '_tenant', t);
  END LOOP;
END $$;
