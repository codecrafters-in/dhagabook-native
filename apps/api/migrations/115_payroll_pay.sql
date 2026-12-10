-- Paying salary records an expense in the chosen account (so Cash and bank, Expenses and the Day book show it); a cancelled leave is kept as history.
ALTER TABLE payroll_entries ADD COLUMN account_id uuid, ADD COLUMN expense_id uuid;
ALTER TABLE leave_requests DROP CONSTRAINT IF EXISTS leave_requests_status_check;
ALTER TABLE leave_requests ADD CONSTRAINT leave_requests_status_check CHECK (status IN ('pending','approved','rejected','cancelled'));
