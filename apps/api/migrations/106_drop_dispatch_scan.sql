-- Packing/delivery scanning, packages and bundle codes were dropped: delivery is only "delivered or not".
DROP TABLE IF EXISTS sales_package_items;
DROP TABLE IF EXISTS sales_packages;
DROP INDEX IF EXISTS bundles_code_uq;
ALTER TABLE bundles DROP COLUMN IF EXISTS code;
ALTER TABLE sales_lines DROP COLUMN IF EXISTS packed, DROP COLUMN IF EXISTS delivered;
