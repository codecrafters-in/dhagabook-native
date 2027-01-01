-- A step of a production order can be done by an outside party (job work): it is sent out with a challan and the next step opens when all of it is back.
ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS outside boolean NOT NULL DEFAULT false, ADD COLUMN IF NOT EXISTS job_party_id uuid,
  ADD COLUMN IF NOT EXISTS job_rate numeric(14,2) NOT NULL DEFAULT 0 CHECK (job_rate >= 0);
ALTER TABLE work_orders ADD CONSTRAINT work_orders_job_party_fk FOREIGN KEY (team_id, job_party_id) REFERENCES parties (team_id, id) ON DELETE SET NULL (job_party_id);
-- Such a job work moves no stock itself (the production order does). work_order_id: the step it is for, empty again once the job is cancelled.
-- plan_id has no foreign key on purpose: the job and its charge stay when the order is deleted.
ALTER TABLE job_works ADD COLUMN IF NOT EXISTS plan_id uuid, ADD COLUMN IF NOT EXISTS work_order_id uuid,
  ADD COLUMN IF NOT EXISTS item_label text NOT NULL DEFAULT '', ADD COLUMN IF NOT EXISTS item_unit text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS item_value numeric(14,2) NOT NULL DEFAULT 0, ADD COLUMN IF NOT EXISTS rate numeric(14,2) NOT NULL DEFAULT 0;
ALTER TABLE job_works ADD CONSTRAINT job_works_step_fk FOREIGN KEY (team_id, work_order_id) REFERENCES work_orders (team_id, id) ON DELETE SET NULL (work_order_id);
CREATE INDEX IF NOT EXISTS job_works_step_idx ON job_works (team_id, work_order_id) WHERE work_order_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS job_works_plan_idx ON job_works (team_id, plan_id) WHERE plan_id IS NOT NULL;
