-- The instruction of a step was changed after the work began: true until the worker has read it.
ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS unread boolean NOT NULL DEFAULT false;
