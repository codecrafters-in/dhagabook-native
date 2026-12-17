-- Fixed break and daily hours per employee. 0 means "not set": breaks are then taken from the punches, as before. Additive only.
ALTER TABLE employees
  ADD COLUMN IF NOT EXISTS break_min int NOT NULL DEFAULT 0 CHECK (break_min BETWEEN 0 AND 480),
  ADD COLUMN IF NOT EXISTS shift_hours numeric(4,2) NOT NULL DEFAULT 0 CHECK (shift_hours BETWEEN 0 AND 24);
