-- Production and job work now move stock: plans consume BOM components and add finished goods; job work issues material and receives pieces.
ALTER TABLE stock_docs DROP CONSTRAINT stock_docs_kind_check;
ALTER TABLE stock_docs ADD CONSTRAINT stock_docs_kind_check CHECK (kind IN ('adjust','transfer','count','make','open','sale','return','purchase','purchase_return','production','job_work'));

ALTER TABLE boms ADD COLUMN output_variant_id uuid, ADD FOREIGN KEY (team_id, output_variant_id) REFERENCES product_variants (team_id, id);

ALTER TABLE production_plans
  ADD COLUMN godown_id uuid, ADD COLUMN output_variant_id uuid, ADD COLUMN stock_doc_id uuid, ADD COLUMN cancel_reason text NOT NULL DEFAULT '',
  ADD FOREIGN KEY (team_id, godown_id) REFERENCES godowns (team_id, id),
  ADD FOREIGN KEY (team_id, output_variant_id) REFERENCES product_variants (team_id, id),
  ADD FOREIGN KEY (team_id, stock_doc_id) REFERENCES stock_docs (team_id, id);

ALTER TABLE job_works
  ADD COLUMN godown_id uuid, ADD COLUMN material_variant_id uuid, ADD COLUMN output_variant_id uuid, ADD COLUMN issued_qty int NOT NULL DEFAULT 0, ADD COLUMN issue_doc_id uuid,
  ADD COLUMN wastage_m numeric(12,2) NOT NULL DEFAULT 0 CHECK (wastage_m >= 0), ADD COLUMN job_charge numeric(12,2) NOT NULL DEFAULT 0 CHECK (job_charge >= 0),
  ADD COLUMN cancelled_at timestamptz, ADD COLUMN cancel_reason text NOT NULL DEFAULT '',
  ADD FOREIGN KEY (team_id, godown_id) REFERENCES godowns (team_id, id),
  ADD FOREIGN KEY (team_id, material_variant_id) REFERENCES product_variants (team_id, id),
  ADD FOREIGN KEY (team_id, output_variant_id) REFERENCES product_variants (team_id, id),
  ADD FOREIGN KEY (team_id, issue_doc_id) REFERENCES stock_docs (team_id, id);

CREATE TABLE job_work_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE, job_work_id uuid NOT NULL,
  received_m numeric(12,2) NOT NULL DEFAULT 0 CHECK (received_m >= 0), wastage_m numeric(12,2) NOT NULL DEFAULT 0 CHECK (wastage_m >= 0), pieces int NOT NULL DEFAULT 0 CHECK (pieces >= 0),
  returned_qty int NOT NULL DEFAULT 0 CHECK (returned_qty >= 0), job_charge numeric(12,2) NOT NULL DEFAULT 0 CHECK (job_charge >= 0), stock_doc_id uuid, created_by uuid, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (team_id, id),
  FOREIGN KEY (team_id, job_work_id) REFERENCES job_works (team_id, id) ON DELETE CASCADE,
  FOREIGN KEY (team_id, stock_doc_id) REFERENCES stock_docs (team_id, id));
ALTER TABLE job_work_receipts ENABLE ROW LEVEL SECURITY; ALTER TABLE job_work_receipts FORCE ROW LEVEL SECURITY;
CREATE POLICY job_work_receipts_tenant ON job_work_receipts USING (team_id = app_tid()) WITH CHECK (team_id = app_tid());
