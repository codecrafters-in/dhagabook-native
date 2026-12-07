-- UI rebuild: stock alerts, rolls, in-transit transfers, count sessions; payment mode/reference/cheques, expense mode/paid-to, account details, bank statement entries.
ALTER TABLE stock_docs ADD COLUMN reason text NOT NULL DEFAULT '';

CREATE TABLE stock_alerts (
  team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE, variant_id uuid NOT NULL, below int NOT NULL CHECK (below >= 0 AND below <= 1000000),
  PRIMARY KEY (team_id, variant_id),
  FOREIGN KEY (team_id, variant_id) REFERENCES product_variants (team_id, id) ON DELETE CASCADE);

-- A roll (thaan) or a cut piece with its own number and length in metres. Registering one can also add it to stock.
CREATE TABLE rolls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  number text NOT NULL, kind text NOT NULL DEFAULT 'roll' CHECK (kind IN ('roll','cut')), variant_id uuid NOT NULL, godown_id uuid NOT NULL,
  length numeric(10,2) NOT NULL CHECK (length > 0), status text NOT NULL DEFAULT 'free' CHECK (status IN ('free','promised','sold')), promised_to text NOT NULL DEFAULT '',
  created_by uuid, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (team_id, id),
  FOREIGN KEY (team_id, variant_id) REFERENCES product_variants (team_id, id),
  FOREIGN KEY (team_id, godown_id) REFERENCES godowns (team_id, id));
CREATE UNIQUE INDEX rolls_number_uq ON rolls (team_id, lower(number));
CREATE INDEX rolls_godown_idx ON rolls (team_id, godown_id, variant_id);

-- A transfer is one or two stock documents: the out-move at once, the in-move at once or when it is received.
CREATE TABLE stock_transfers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  number text NOT NULL, doc_id uuid NOT NULL, status text NOT NULL CHECK (status IN ('transit','received')), receive_doc_id uuid, received_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (team_id, id),
  FOREIGN KEY (team_id, doc_id) REFERENCES stock_docs (team_id, id),
  FOREIGN KEY (team_id, receive_doc_id) REFERENCES stock_docs (team_id, id));
CREATE UNIQUE INDEX stock_transfers_number_uq ON stock_transfers (team_id, number);
CREATE UNIQUE INDEX stock_transfers_doc_uq ON stock_transfers (team_id, doc_id);

CREATE TABLE stock_counts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  number text NOT NULL, godown_id uuid NOT NULL, status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','posted')), note text NOT NULL DEFAULT '',
  doc_id uuid, created_by uuid, created_at timestamptz NOT NULL DEFAULT clock_timestamp(), posted_at timestamptz,
  UNIQUE (team_id, id),
  FOREIGN KEY (team_id, godown_id) REFERENCES godowns (team_id, id),
  FOREIGN KEY (team_id, doc_id) REFERENCES stock_docs (team_id, id));
CREATE UNIQUE INDEX stock_counts_number_uq ON stock_counts (team_id, number);
CREATE TABLE stock_count_lines (
  team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE, count_id uuid NOT NULL, variant_id uuid NOT NULL, system_qty int NOT NULL, counted_qty int CHECK (counted_qty >= 0),
  PRIMARY KEY (count_id, variant_id),
  FOREIGN KEY (team_id, count_id) REFERENCES stock_counts (team_id, id) ON DELETE CASCADE,
  FOREIGN KEY (team_id, variant_id) REFERENCES product_variants (team_id, id));

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['stock_alerts','rolls','stock_transfers','stock_counts','stock_count_lines'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I USING (team_id = app_tid()) WITH CHECK (team_id = app_tid())', t || '_tenant', t);
  END LOOP;
END $$;

-- Payments and expenses: how the money moved.
ALTER TABLE payments ADD COLUMN mode text NOT NULL DEFAULT 'cash' CHECK (mode IN ('cash','upi','bank','cheque','card')),
  ADD COLUMN reference text NOT NULL DEFAULT '',
  ADD COLUMN cheque_status text CHECK (cheque_status IN ('pending','cleared','bounced')),
  ADD CONSTRAINT payments_cheque_chk CHECK ((mode = 'cheque') = (cheque_status IS NOT NULL));
ALTER TABLE expenses ADD COLUMN mode text NOT NULL DEFAULT 'cash' CHECK (mode IN ('cash','upi','bank','cheque','card')), ADD COLUMN paid_to text NOT NULL DEFAULT '';

-- Extra details of a cash or bank account (the account row itself belongs to the parties module).
CREATE TABLE account_meta (
  team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE, account_id uuid NOT NULL, book text NOT NULL CHECK (book IN ('gst','ch')),
  last4 text NOT NULL DEFAULT '' CHECK (last4 ~ '^[0-9]{0,4}$'), note text NOT NULL DEFAULT '', last_matched_at timestamptz,
  PRIMARY KEY (team_id, account_id),
  FOREIGN KEY (team_id, account_id) REFERENCES accounts (team_id, id) ON DELETE CASCADE);

-- Bank statement lines imported for matching. amount: positive money in, negative money out.
CREATE TABLE bank_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE, book text NOT NULL CHECK (book IN ('gst','ch')),
  account_id uuid NOT NULL, entry_date date NOT NULL, text text NOT NULL DEFAULT '', amount numeric(14,2) NOT NULL CHECK (amount <> 0),
  match_kind text CHECK (match_kind IN ('payment','expense')), match_id uuid, matched_at timestamptz, created_by uuid, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK ((match_kind IS NULL) = (match_id IS NULL)),
  UNIQUE (team_id, id),
  FOREIGN KEY (team_id, account_id) REFERENCES accounts (team_id, id));
CREATE INDEX bank_entries_account_idx ON bank_entries (team_id, account_id, entry_date DESC);
DO $$ BEGIN
  EXECUTE 'ALTER TABLE account_meta ENABLE ROW LEVEL SECURITY'; EXECUTE 'ALTER TABLE account_meta FORCE ROW LEVEL SECURITY';
  EXECUTE 'ALTER TABLE bank_entries ENABLE ROW LEVEL SECURITY'; EXECUTE 'ALTER TABLE bank_entries FORCE ROW LEVEL SECURITY';
END $$;
CREATE POLICY account_meta_tenant ON account_meta USING (team_id = app_tid() AND (book = 'gst' OR app_ch())) WITH CHECK (team_id = app_tid() AND (book = 'gst' OR app_ch()));
CREATE POLICY bank_entries_tenant ON bank_entries USING (team_id = app_tid() AND (book = 'gst' OR app_ch())) WITH CHECK (team_id = app_tid() AND (book = 'gst' OR app_ch()));
