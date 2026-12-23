-- A bill of materials says who makes the product: in the house (a production order) or outside (job work).
ALTER TABLE boms ADD COLUMN IF NOT EXISTS make_by text NOT NULL DEFAULT 'inhouse';
ALTER TABLE boms ADD CONSTRAINT boms_make_by_chk CHECK (make_by IN ('inhouse', 'jobwork'));
ALTER TABLE boms ADD COLUMN IF NOT EXISTS job_party_id uuid;
ALTER TABLE boms ADD COLUMN IF NOT EXISTS work_type text NOT NULL DEFAULT '';
-- A job work can send more than one material: the first stays in material_variant_id, the others are listed here.
ALTER TABLE job_works ADD COLUMN IF NOT EXISTS extra_materials jsonb NOT NULL DEFAULT '[]'::jsonb;
