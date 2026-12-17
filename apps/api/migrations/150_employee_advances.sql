-- Salary advances given to an employee: one row per payment, so the employee page can show a ledger.
-- The running balance stays in employees.advance (payroll recovers it); the money leaves an account as an expense.
CREATE TABLE IF NOT EXISTS employee_advances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  adv_date date NOT NULL,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  mode text NOT NULL DEFAULT 'cash',
  account_id uuid,
  expense_id uuid,
  note text NOT NULL DEFAULT '',
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS employee_advances_emp_idx ON employee_advances (team_id, employee_id, adv_date DESC);
ALTER TABLE employee_advances ENABLE ROW LEVEL SECURITY;
ALTER TABLE employee_advances FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS employee_advances_tenant ON employee_advances;
CREATE POLICY employee_advances_tenant ON employee_advances FOR ALL USING (team_id = app_tid()) WITH CHECK (team_id = app_tid());
GRANT SELECT, INSERT, UPDATE, DELETE ON employee_advances TO app_user;

-- A transfer that is still on the way can be cancelled (stock goes back to the sending godown).
ALTER TABLE stock_transfers DROP CONSTRAINT IF EXISTS stock_transfers_status_check;
ALTER TABLE stock_transfers ADD CONSTRAINT stock_transfers_status_check CHECK (status IN ('transit','received','cancelled'));
