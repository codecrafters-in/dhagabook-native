-- Where an employee's salary goes: bank account or UPI.
ALTER TABLE employees ADD COLUMN IF NOT EXISTS bank_name text NOT NULL DEFAULT '', ADD COLUMN IF NOT EXISTS bank_account_name text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS bank_account_no text NOT NULL DEFAULT '', ADD COLUMN IF NOT EXISTS bank_ifsc text NOT NULL DEFAULT '', ADD COLUMN IF NOT EXISTS upi_id text NOT NULL DEFAULT '';
