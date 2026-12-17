-- Service / charge items (freight, packing, stitching): billed like any item but they carry no stock.
ALTER TABLE products ADD COLUMN IF NOT EXISTS is_service boolean NOT NULL DEFAULT false;
