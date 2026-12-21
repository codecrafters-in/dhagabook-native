-- When someone leaves (resigns), the last working day and the reason are kept, so payroll can still pay them for the days they worked.
ALTER TABLE employees ADD COLUMN IF NOT EXISTS left_on date;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS left_reason text NOT NULL DEFAULT '';
