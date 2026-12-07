-- Party form from the design: PAN, contact person, delivery address, credit limit, bank details, agent commission, extra details.
ALTER TABLE parties
  ADD COLUMN pan text NOT NULL DEFAULT '' CHECK (pan = '' OR pan ~ '^[A-Z]{5}[0-9]{4}[A-Z]$'),
  ADD COLUMN contact_person text NOT NULL DEFAULT '' CHECK (char_length(contact_person) <= 80),
  ADD COLUMN delivery_address text NOT NULL DEFAULT '' CHECK (char_length(delivery_address) <= 300),
  ADD COLUMN credit_limit numeric(14,2) NOT NULL DEFAULT 0 CHECK (credit_limit >= 0),
  ADD COLUMN bank_account_name text NOT NULL DEFAULT '' CHECK (char_length(bank_account_name) <= 80),
  ADD COLUMN bank_account_no text NOT NULL DEFAULT '' CHECK (char_length(bank_account_no) <= 30),
  ADD COLUMN bank_ifsc text NOT NULL DEFAULT '' CHECK (bank_ifsc = '' OR bank_ifsc ~ '^[A-Z]{4}0[A-Z0-9]{6}$'),
  ADD COLUMN commission_rate numeric(5,2) NOT NULL DEFAULT 0 CHECK (commission_rate BETWEEN 0 AND 100),
  ADD COLUMN commission_basis text NOT NULL DEFAULT 'payment' CHECK (commission_basis IN ('payment', 'billing')),
  ADD COLUMN extra jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(extra) = 'array');
CREATE INDEX parties_agent_idx ON parties (team_id, agent_id) WHERE agent_id IS NOT NULL;
CREATE INDEX parties_city_idx ON parties (team_id, lower(city)) WHERE city <> '';
