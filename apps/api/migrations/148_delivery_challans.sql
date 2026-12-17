-- Delivery challan as its own document (from an order or invoice, or on its own): own number, transporter, LR, vehicle and the goods sent.
CREATE TABLE IF NOT EXISTS delivery_challans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  number text NOT NULL, doc_id uuid, party_id uuid NOT NULL, challan_date date NOT NULL DEFAULT CURRENT_DATE,
  transporter_id uuid, lr_no text NOT NULL DEFAULT '', vehicle_no text NOT NULL DEFAULT '', reason text NOT NULL DEFAULT 'Supply of goods', note text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','cancelled')), created_by uuid, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (team_id, id), UNIQUE (team_id, number),
  FOREIGN KEY (team_id, party_id) REFERENCES parties (team_id, id), FOREIGN KEY (team_id, transporter_id) REFERENCES parties (team_id, id), FOREIGN KEY (team_id, doc_id) REFERENCES sales_docs (team_id, id));
CREATE TABLE IF NOT EXISTS delivery_challan_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE, challan_id uuid NOT NULL,
  variant_id uuid NOT NULL, qty numeric(14,3) NOT NULL CHECK (qty > 0), pieces text NOT NULL DEFAULT '', sort int NOT NULL DEFAULT 0,
  FOREIGN KEY (team_id, challan_id) REFERENCES delivery_challans (team_id, id) ON DELETE CASCADE, FOREIGN KEY (team_id, variant_id) REFERENCES product_variants (team_id, id));
CREATE INDEX IF NOT EXISTS delivery_challans_doc_idx ON delivery_challans (team_id, doc_id);
CREATE INDEX IF NOT EXISTS delivery_challan_lines_idx ON delivery_challan_lines (team_id, challan_id);
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['delivery_challans','delivery_challan_lines'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t); EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = t AND policyname = t || '_tenant') THEN
      EXECUTE format('CREATE POLICY %I ON %I USING (team_id = app_tid()) WITH CHECK (team_id = app_tid())', t || '_tenant', t);
    END IF;
  END LOOP;
END $$;
