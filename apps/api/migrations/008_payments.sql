-- S7: receipts and vendor payments with oldest-first allocation, deductions, advances, expenses, transfers.
CREATE TABLE payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('receipt','payment')), book text NOT NULL CHECK (book IN ('gst','ch')), number text NOT NULL,
  party_id uuid NOT NULL, account_id uuid NOT NULL, amount numeric(14,2) NOT NULL CHECK (amount >= 0),
  deduction numeric(14,2) NOT NULL DEFAULT 0 CHECK (deduction >= 0), deduction_kind text NOT NULL DEFAULT '' CHECK (deduction_kind IN ('','kasar','vatav','discount')),
  advance_left numeric(14,2) NOT NULL DEFAULT 0 CHECK (advance_left >= 0),
  pay_date date NOT NULL, note text NOT NULL DEFAULT '', status text NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed','cancelled')), cancel_reason text NOT NULL DEFAULT '',
  idem_key text, created_by uuid, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (amount + deduction > 0), CHECK ((deduction = 0) = (deduction_kind = '')),
  UNIQUE (team_id, id),
  FOREIGN KEY (team_id, party_id) REFERENCES parties (team_id, id),
  FOREIGN KEY (team_id, account_id) REFERENCES accounts (team_id, id));
CREATE UNIQUE INDEX payments_number_uq ON payments (team_id, kind, book, number);
CREATE UNIQUE INDEX payments_idem_uq ON payments (team_id, idem_key) WHERE idem_key IS NOT NULL;
CREATE INDEX payments_party_idx ON payments (team_id, party_id, pay_date);
CREATE INDEX payments_account_idx ON payments (team_id, account_id, pay_date);

CREATE TABLE payment_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE, book text NOT NULL,
  payment_id uuid NOT NULL, invoice_id uuid, opening_id uuid, amount numeric(14,2) NOT NULL CHECK (amount > 0),
  CHECK (num_nonnulls(invoice_id, opening_id) = 1),
  FOREIGN KEY (team_id, payment_id) REFERENCES payments (team_id, id),
  FOREIGN KEY (team_id, invoice_id) REFERENCES sales_docs (team_id, id),
  FOREIGN KEY (team_id, opening_id) REFERENCES opening_bills (team_id, id));
CREATE INDEX alloc_invoice_idx ON payment_allocations (team_id, invoice_id) WHERE invoice_id IS NOT NULL;
CREATE INDEX alloc_opening_idx ON payment_allocations (team_id, opening_id) WHERE opening_id IS NOT NULL;
CREATE INDEX alloc_payment_idx ON payment_allocations (team_id, payment_id);

CREATE TABLE expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE, book text NOT NULL CHECK (book IN ('gst','ch')),
  account_id uuid NOT NULL, category text NOT NULL, amount numeric(14,2) NOT NULL CHECK (amount > 0), exp_date date NOT NULL, note text NOT NULL DEFAULT '',
  created_by uuid, created_at timestamptz NOT NULL DEFAULT clock_timestamp(), UNIQUE (team_id, id),
  FOREIGN KEY (team_id, account_id) REFERENCES accounts (team_id, id));
CREATE INDEX expenses_account_idx ON expenses (team_id, account_id, exp_date);

CREATE TABLE account_transfers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE, from_book text NOT NULL, to_book text NOT NULL,
  from_account_id uuid NOT NULL, to_account_id uuid NOT NULL, amount numeric(14,2) NOT NULL CHECK (amount > 0), tr_date date NOT NULL, note text NOT NULL DEFAULT '',
  created_by uuid, created_at timestamptz NOT NULL DEFAULT clock_timestamp(), CHECK (from_account_id <> to_account_id), UNIQUE (team_id, id),
  FOREIGN KEY (team_id, from_account_id) REFERENCES accounts (team_id, id),
  FOREIGN KEY (team_id, to_account_id) REFERENCES accounts (team_id, id));

-- A row touching the CH book is visible only with the CH right; a transfer between books needs the right on both sides.
DO $$ BEGIN
  EXECUTE 'ALTER TABLE payments ENABLE ROW LEVEL SECURITY'; EXECUTE 'ALTER TABLE payments FORCE ROW LEVEL SECURITY';
  EXECUTE 'ALTER TABLE payment_allocations ENABLE ROW LEVEL SECURITY'; EXECUTE 'ALTER TABLE payment_allocations FORCE ROW LEVEL SECURITY';
  EXECUTE 'ALTER TABLE expenses ENABLE ROW LEVEL SECURITY'; EXECUTE 'ALTER TABLE expenses FORCE ROW LEVEL SECURITY';
  EXECUTE 'ALTER TABLE account_transfers ENABLE ROW LEVEL SECURITY'; EXECUTE 'ALTER TABLE account_transfers FORCE ROW LEVEL SECURITY';
END $$;
CREATE POLICY payments_tenant ON payments USING (team_id = app_tid() AND (book = 'gst' OR app_ch())) WITH CHECK (team_id = app_tid() AND (book = 'gst' OR app_ch()));
CREATE POLICY payment_allocations_tenant ON payment_allocations USING (team_id = app_tid() AND (book = 'gst' OR app_ch())) WITH CHECK (team_id = app_tid() AND (book = 'gst' OR app_ch()));
CREATE POLICY expenses_tenant ON expenses USING (team_id = app_tid() AND (book = 'gst' OR app_ch())) WITH CHECK (team_id = app_tid() AND (book = 'gst' OR app_ch()));
CREATE POLICY account_transfers_tenant ON account_transfers USING (team_id = app_tid() AND ((from_book = 'gst' AND to_book = 'gst') OR app_ch())) WITH CHECK (team_id = app_tid() AND ((from_book = 'gst' AND to_book = 'gst') OR app_ch()));
