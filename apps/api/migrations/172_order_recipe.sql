-- A production order keeps its own copy of what it uses and its steps (so it can also be made without a bill of materials, and a later change to the bill does not touch it),
-- how many good pieces came out, and for each step the time worked, the good and rejected pieces and a note.
ALTER TABLE production_plans ADD COLUMN IF NOT EXISTS lines jsonb, ADD COLUMN IF NOT EXISTS lines_for numeric(14,3), ADD COLUMN IF NOT EXISTS made_qty numeric(14,3);
ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS worked_sec integer NOT NULL DEFAULT 0, ADD COLUMN IF NOT EXISTS running_since timestamptz,
  ADD COLUMN IF NOT EXISTS done_qty numeric(14,3), ADD COLUMN IF NOT EXISTS reject_qty numeric(14,3) NOT NULL DEFAULT 0, ADD COLUMN IF NOT EXISTS note text NOT NULL DEFAULT '';
UPDATE work_orders SET running_since = started_at WHERE status = 'in_progress' AND running_since IS NULL;
