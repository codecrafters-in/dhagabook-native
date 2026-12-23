-- Who does a step: the employee whose PIN started it (or carried it on after a pause).
ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS employee_id uuid;
ALTER TABLE work_orders ADD CONSTRAINT work_orders_employee_fk FOREIGN KEY (team_id, employee_id) REFERENCES employees (team_id, id) ON DELETE SET NULL (employee_id);
