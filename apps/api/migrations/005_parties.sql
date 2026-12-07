-- S4: parties (customers, vendors, agents, transporters), opening balances, cash and bank accounts.
CREATE TABLE parties (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  name text NOT NULL,
  is_customer boolean NOT NULL DEFAULT false, is_vendor boolean NOT NULL DEFAULT false, is_agent boolean NOT NULL DEFAULT false, is_transporter boolean NOT NULL DEFAULT false,
  phone text NOT NULL DEFAULT '', phone_key text GENERATED ALWAYS AS (right(regexp_replace(phone, '\D', '', 'g'), 10)) STORED,
  email text NOT NULL DEFAULT '', gstin text NOT NULL DEFAULT '', state_code text,
  address text NOT NULL DEFAULT '', city text NOT NULL DEFAULT '', pincode text NOT NULL DEFAULT '',
  pricelist_id uuid, agent_id uuid, credit_days int NOT NULL DEFAULT 0 CHECK (credit_days >= 0), notes text NOT NULL DEFAULT '',
  archived boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (is_customer OR is_vendor OR is_agent OR is_transporter),
  UNIQUE (team_id, id),
  FOREIGN KEY (team_id, pricelist_id) REFERENCES pricelists (team_id, id),
  FOREIGN KEY (team_id, agent_id) REFERENCES parties (team_id, id));
CREATE UNIQUE INDEX parties_gstin_uq ON parties (team_id, gstin) WHERE gstin <> '';
CREATE INDEX parties_list_idx ON parties (team_id, created_at DESC, id DESC);
CREATE INDEX parties_phone_idx ON parties (team_id, phone_key) WHERE phone_key <> '';
CREATE INDEX parties_name_trgm ON parties USING gin (name gin_trgm_ops);

-- Old dues, one row per bill. The CH book is only visible to members with the CH right (policy below).
CREATE TABLE opening_bills (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE, party_id uuid NOT NULL,
  book text NOT NULL CHECK (book IN ('gst', 'ch')), type text NOT NULL CHECK (type IN ('receivable', 'payable')),
  amount numeric(14,2) NOT NULL CHECK (amount > 0), bill_date date NOT NULL, due_date date, ref text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (team_id, id),
  FOREIGN KEY (team_id, party_id) REFERENCES parties (team_id, id));
CREATE INDEX opening_bills_party_idx ON opening_bills (team_id, party_id);

CREATE TABLE accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  name text NOT NULL, kind text NOT NULL CHECK (kind IN ('cash', 'bank')), book text NOT NULL DEFAULT 'gst' CHECK (book IN ('gst', 'ch')),
  opening_amount numeric(14,2) NOT NULL DEFAULT 0, opening_date date NOT NULL DEFAULT current_date, archived boolean NOT NULL DEFAULT false,
  UNIQUE (team_id, id));
CREATE UNIQUE INDEX accounts_name_uq ON accounts (team_id, lower(name));

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['parties','opening_bills','accounts'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
  END LOOP;
END $$;
CREATE POLICY parties_tenant ON parties USING (team_id = app_tid()) WITH CHECK (team_id = app_tid());
CREATE POLICY opening_bills_tenant ON opening_bills USING (team_id = app_tid() AND (book = 'gst' OR app_ch())) WITH CHECK (team_id = app_tid() AND (book = 'gst' OR app_ch()));
CREATE POLICY accounts_tenant ON accounts USING (team_id = app_tid() AND (book = 'gst' OR app_ch())) WITH CHECK (team_id = app_tid() AND (book = 'gst' OR app_ch()));
