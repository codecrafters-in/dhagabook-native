-- A commission payout now comes out of a cash or bank account like any other money paid: it is booked as an expense
-- (category "Agent commission") so cash and bank balances, the day book and profit and loss all see it.
-- Older payouts have no account and stay as they were.
ALTER TABLE commission_payouts ADD COLUMN IF NOT EXISTS account_id uuid REFERENCES accounts(id);
ALTER TABLE commission_payouts ADD COLUMN IF NOT EXISTS expense_id uuid REFERENCES expenses(id) ON DELETE SET NULL;
