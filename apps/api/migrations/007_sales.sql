-- S6: sales documents (quotation, order, invoice, credit note) in the GST and CH books.
ALTER TABLE stock_docs DROP CONSTRAINT stock_docs_kind_check;
ALTER TABLE stock_docs ADD CONSTRAINT stock_docs_kind_check CHECK (kind IN ('adjust','transfer','count','make','open','sale','return'));

CREATE TABLE sales_docs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('quotation','order','invoice','credit_note')),
  book text NOT NULL CHECK (book IN ('gst','ch')), number text NOT NULL,
  status text NOT NULL CHECK (status IN ('draft','confirmed','converted','invoiced','cancelled')),
  party_id uuid NOT NULL, doc_date date NOT NULL, due_date date, place_of_supply text,
  ch_percent numeric(5,2) NOT NULL DEFAULT 0 CHECK (ch_percent >= 0 AND ch_percent < 100),
  parent_id uuid, pair_id uuid, stock_doc_id uuid, godown_id uuid,
  cancel_reason text NOT NULL DEFAULT '', note text NOT NULL DEFAULT '', idem_key text,
  subtotal numeric(14,2) NOT NULL, cgst numeric(14,2) NOT NULL DEFAULT 0, sgst numeric(14,2) NOT NULL DEFAULT 0, igst numeric(14,2) NOT NULL DEFAULT 0,
  round_off numeric(6,2) NOT NULL DEFAULT 0, total numeric(14,2) NOT NULL,
  created_by uuid, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (team_id, id),
  FOREIGN KEY (team_id, party_id) REFERENCES parties (team_id, id),
  FOREIGN KEY (team_id, parent_id) REFERENCES sales_docs (team_id, id),
  FOREIGN KEY (team_id, pair_id) REFERENCES sales_docs (team_id, id),
  FOREIGN KEY (team_id, godown_id) REFERENCES godowns (team_id, id));
CREATE UNIQUE INDEX sales_docs_number_uq ON sales_docs (team_id, kind, book, number);
CREATE UNIQUE INDEX sales_docs_idem_uq ON sales_docs (team_id, idem_key) WHERE idem_key IS NOT NULL;
CREATE INDEX sales_docs_list_idx ON sales_docs (team_id, created_at DESC, id DESC);
CREATE INDEX sales_docs_party_idx ON sales_docs (team_id, party_id);

CREATE TABLE sales_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE, doc_id uuid NOT NULL, book text NOT NULL,
  variant_id uuid NOT NULL, qty int NOT NULL CHECK (qty > 0), rate numeric(16,4) NOT NULL CHECK (rate >= 0), tax_pct numeric(5,2) NOT NULL DEFAULT 0,
  taxable numeric(14,2) NOT NULL, tax numeric(14,2) NOT NULL DEFAULT 0, sort int NOT NULL DEFAULT 0,
  FOREIGN KEY (team_id, doc_id) REFERENCES sales_docs (team_id, id) ON DELETE CASCADE,
  FOREIGN KEY (team_id, variant_id) REFERENCES product_variants (team_id, id));
CREATE INDEX sales_lines_doc_idx ON sales_lines (team_id, doc_id);

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['sales_docs','sales_lines'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I USING (team_id = app_tid() AND (book = ''gst'' OR app_ch())) WITH CHECK (team_id = app_tid() AND (book = ''gst'' OR app_ch()))', t || '_tenant', t);
  END LOOP;
END $$;
