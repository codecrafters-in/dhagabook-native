-- Purchase orders: orders placed with vendors; goods are received (stock in) in one or more receipts; can be turned into a vendor bill.
CREATE TABLE purchase_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  number text NOT NULL, status text NOT NULL CHECK (status IN ('draft','sent','part_received','received','cancelled')),
  party_id uuid NOT NULL, po_date date NOT NULL, expected_date date, godown_id uuid, bill_id uuid,
  note text NOT NULL DEFAULT '', cancel_reason text NOT NULL DEFAULT '',
  subtotal numeric(14,2) NOT NULL, tax numeric(14,2) NOT NULL DEFAULT 0, total numeric(14,2) NOT NULL,
  created_by uuid, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (team_id, id), UNIQUE (team_id, number),
  FOREIGN KEY (team_id, party_id) REFERENCES parties (team_id, id),
  FOREIGN KEY (team_id, godown_id) REFERENCES godowns (team_id, id),
  FOREIGN KEY (team_id, bill_id) REFERENCES sales_docs (team_id, id));
CREATE INDEX purchase_orders_list_idx ON purchase_orders (team_id, created_at DESC, id DESC);

CREATE TABLE purchase_order_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE, po_id uuid NOT NULL,
  variant_id uuid NOT NULL, qty int NOT NULL CHECK (qty > 0), received_qty int NOT NULL DEFAULT 0 CHECK (received_qty >= 0 AND received_qty <= qty),
  rate numeric(16,4) NOT NULL CHECK (rate >= 0), tax_pct numeric(5,2) NOT NULL DEFAULT 0, taxable numeric(14,2) NOT NULL, tax numeric(14,2) NOT NULL DEFAULT 0, sort int NOT NULL DEFAULT 0,
  FOREIGN KEY (team_id, po_id) REFERENCES purchase_orders (team_id, id) ON DELETE CASCADE,
  FOREIGN KEY (team_id, variant_id) REFERENCES product_variants (team_id, id));
CREATE INDEX purchase_order_lines_po_idx ON purchase_order_lines (team_id, po_id);

-- One row per receipt; the idempotency key makes a retried receipt post its stock once.
CREATE TABLE purchase_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE, po_id uuid NOT NULL,
  godown_id uuid NOT NULL, stock_doc_id uuid NOT NULL, idem_key text, created_by uuid, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY (team_id, po_id) REFERENCES purchase_orders (team_id, id) ON DELETE CASCADE,
  FOREIGN KEY (team_id, godown_id) REFERENCES godowns (team_id, id));
CREATE UNIQUE INDEX purchase_receipts_idem_uq ON purchase_receipts (team_id, idem_key) WHERE idem_key IS NOT NULL;

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['purchase_orders','purchase_order_lines','purchase_receipts'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I USING (team_id = app_tid()) WITH CHECK (team_id = app_tid())', t || '_tenant', t);
  END LOOP;
END $$;
