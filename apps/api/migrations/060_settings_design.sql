-- Settings screens: company/bank details, per-section preferences, richer masters, invite details.
ALTER TABLE team_company
  ADD COLUMN trade_name text NOT NULL DEFAULT '', ADD COLUMN pan text NOT NULL DEFAULT '',
  ADD COLUMN bank_name text NOT NULL DEFAULT '', ADD COLUMN bank_holder text NOT NULL DEFAULT '', ADD COLUMN bank_account text NOT NULL DEFAULT '',
  ADD COLUMN bank_ifsc text NOT NULL DEFAULT '', ADD COLUMN upi_id text NOT NULL DEFAULT '', ADD COLUMN books_locked_till date,
  ADD COLUMN prefs jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE units ADD COLUMN used_for text NOT NULL DEFAULT '', ADD COLUMN converts_to text NOT NULL DEFAULT '';

ALTER TABLE godowns DROP CONSTRAINT godowns_kind_check;
ALTER TABLE godowns ADD CONSTRAINT godowns_kind_check CHECK (kind IN ('godown', 'shop', 'agent')),
  ADD COLUMN city text NOT NULL DEFAULT '', ADD COLUMN in_charge text NOT NULL DEFAULT '';

ALTER TABLE tax_rates ADD COLUMN hsn_default text NOT NULL DEFAULT '', ADD COLUMN applies_to text NOT NULL DEFAULT 'Sales and purchase';

ALTER TABLE payment_terms ADD COLUMN early_discount_pct numeric(5,2) NOT NULL DEFAULT 0 CHECK (early_discount_pct BETWEEN 0 AND 100),
  ADD COLUMN early_discount_days int NOT NULL DEFAULT 0 CHECK (early_discount_days >= 0), ADD COLUMN on_agent boolean NOT NULL DEFAULT false;

-- Who an invite is for: shown in Settings > Users until the person accepts.
ALTER TABLE team_invites ADD COLUMN name text NOT NULL DEFAULT '', ADD COLUMN phone text NOT NULL DEFAULT '', ADD COLUMN godown_id uuid;
