-- Agent commission: rules per agent (customer / category / product), earned-as-paid entries, payouts.
CREATE TABLE commission_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE, agent_id uuid NOT NULL,
  scope text NOT NULL CHECK (scope IN ('customer','category','product')), customer_id uuid, category_id uuid, product_id uuid,
  rate numeric(5,2) NOT NULL CHECK (rate BETWEEN 0 AND 100), created_by uuid, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (team_id, id),
  CHECK ((scope = 'customer' AND customer_id IS NOT NULL AND category_id IS NULL AND product_id IS NULL)
      OR (scope = 'category' AND category_id IS NOT NULL AND customer_id IS NULL AND product_id IS NULL)
      OR (scope = 'product' AND product_id IS NOT NULL AND customer_id IS NULL AND category_id IS NULL)),
  FOREIGN KEY (team_id, agent_id) REFERENCES parties (team_id, id),
  FOREIGN KEY (team_id, customer_id) REFERENCES parties (team_id, id),
  FOREIGN KEY (team_id, category_id) REFERENCES categories (team_id, id),
  FOREIGN KEY (team_id, product_id) REFERENCES products (team_id, id));
CREATE UNIQUE INDEX commission_rules_uq ON commission_rules (team_id, agent_id, scope, coalesce(customer_id, category_id, product_id));

-- One row per earning or reversal. amount is signed: earned > 0 (cash applied x rate), reversed < 0 (credit note or cancelled receipt).
CREATE TABLE commission_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE, agent_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('earned','reversed')), invoice_id uuid NOT NULL, payment_id uuid, credit_note_id uuid, allocation_id uuid,
  base numeric(14,2) NOT NULL, rate numeric(7,4) NOT NULL, amount numeric(14,2) NOT NULL, entry_date date NOT NULL DEFAULT current_date, note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK ((kind = 'earned' AND amount >= 0) OR (kind = 'reversed' AND amount <= 0)),
  FOREIGN KEY (team_id, agent_id) REFERENCES parties (team_id, id),
  FOREIGN KEY (team_id, invoice_id) REFERENCES sales_docs (team_id, id));
CREATE INDEX commission_entries_agent_idx ON commission_entries (team_id, agent_id, entry_date);
CREATE INDEX commission_entries_invoice_idx ON commission_entries (team_id, invoice_id);
CREATE INDEX commission_entries_payment_idx ON commission_entries (team_id, payment_id) WHERE payment_id IS NOT NULL;

CREATE TABLE commission_payouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE, agent_id uuid NOT NULL,
  amount numeric(14,2) NOT NULL CHECK (amount > 0), pay_date date NOT NULL DEFAULT current_date, mode text NOT NULL DEFAULT 'cash', reference text NOT NULL DEFAULT '', note text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed','cancelled')), created_by uuid, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (team_id, id), FOREIGN KEY (team_id, agent_id) REFERENCES parties (team_id, id));
CREATE INDEX commission_payouts_agent_idx ON commission_payouts (team_id, agent_id, pay_date);

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['commission_rules','commission_entries','commission_payouts'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t); EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I USING (team_id = app_tid()) WITH CHECK (team_id = app_tid())', t || '_tenant', t);
  END LOOP;
END $$;
