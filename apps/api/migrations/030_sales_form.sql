-- UI rebuild: invoice form fields (agent, payment terms, transporter, LR no), per-line discount, quotation validity, order fulfilment, saved drafts.
ALTER TABLE sales_docs ADD COLUMN agent_id uuid, ADD COLUMN agent_commission_pct numeric(5,2) NOT NULL DEFAULT 0,
  ADD COLUMN terms_days int CHECK (terms_days IS NULL OR terms_days >= 0), ADD COLUMN transporter_id uuid, ADD COLUMN lr_no text NOT NULL DEFAULT '',
  ADD COLUMN valid_till date, ADD COLUMN fulfil_status text NOT NULL DEFAULT 'to_pack' CHECK (fulfil_status IN ('to_pack','ready','delivered')),
  ADD COLUMN vendor_bill_no text NOT NULL DEFAULT '', ADD COLUMN vendor_bill_date date,
  ADD CONSTRAINT sales_docs_agent_fk FOREIGN KEY (team_id, agent_id) REFERENCES parties (team_id, id),
  ADD CONSTRAINT sales_docs_transporter_fk FOREIGN KEY (team_id, transporter_id) REFERENCES parties (team_id, id);
ALTER TABLE sales_lines ADD COLUMN disc_pct numeric(5,2) NOT NULL DEFAULT 0 CHECK (disc_pct >= 0 AND disc_pct <= 100);
CREATE INDEX sales_docs_agent_idx ON sales_docs (team_id, agent_id) WHERE agent_id IS NOT NULL;

-- An unfinished invoice or vendor bill: no number, no stock movement, not in any report. Confirming it issues the real document and deletes the draft.
CREATE TABLE sales_drafts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('invoice','bill')), party_id uuid, doc_date date NOT NULL, total numeric(14,2) NOT NULL DEFAULT 0,
  ch boolean NOT NULL DEFAULT false, payload jsonb NOT NULL, created_by uuid,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(), updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (team_id, id), FOREIGN KEY (team_id, party_id) REFERENCES parties (team_id, id));
CREATE INDEX sales_drafts_list_idx ON sales_drafts (team_id, kind, updated_at DESC, id DESC);
ALTER TABLE sales_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales_drafts FORCE ROW LEVEL SECURITY;
CREATE POLICY sales_drafts_tenant ON sales_drafts USING (team_id = app_tid() AND (NOT ch OR app_ch())) WITH CHECK (team_id = app_tid() AND (NOT ch OR app_ch()));
