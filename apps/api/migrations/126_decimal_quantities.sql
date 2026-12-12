-- Fabric is sold, stocked and sent out by the metre, so quantities must hold fractions (12.5 m, 90.5 m roll, 0.4 m).
-- Every stock / sale / purchase / job-work quantity becomes numeric(14,3). Existing whole numbers are kept exactly.
-- Not changed on purpose: bundle_items.qty and package contents (pieces per size) and job_work_receipts.pieces (a piece count).
ALTER TABLE stock_moves ALTER COLUMN qty TYPE numeric(14,3), ALTER COLUMN expected TYPE numeric(14,3);
ALTER TABLE stock_levels ALTER COLUMN qty TYPE numeric(14,3);
ALTER TABLE bundle_levels ALTER COLUMN qty TYPE numeric(14,3);
ALTER TABLE sales_lines ALTER COLUMN qty TYPE numeric(14,3);
ALTER TABLE purchase_order_lines ALTER COLUMN qty TYPE numeric(14,3), ALTER COLUMN received_qty TYPE numeric(14,3), ALTER COLUMN billed_qty TYPE numeric(14,3);
ALTER TABLE stock_count_lines ALTER COLUMN system_qty TYPE numeric(14,3), ALTER COLUMN counted_qty TYPE numeric(14,3);
ALTER TABLE stock_alerts ALTER COLUMN below TYPE numeric(14,3);
ALTER TABLE products ALTER COLUMN alert_below TYPE numeric(14,3), ALTER COLUMN reorder_to TYPE numeric(14,3);
ALTER TABLE rolls ALTER COLUMN length TYPE numeric(14,3);
ALTER TABLE job_works ALTER COLUMN sent_m TYPE numeric(14,3), ALTER COLUMN received_m TYPE numeric(14,3), ALTER COLUMN wastage_m TYPE numeric(14,3), ALTER COLUMN issued_qty TYPE numeric(14,3);
ALTER TABLE job_work_receipts ALTER COLUMN received_m TYPE numeric(14,3), ALTER COLUMN wastage_m TYPE numeric(14,3), ALTER COLUMN returned_qty TYPE numeric(14,3);
ALTER TABLE boms ALTER COLUMN output_qty TYPE numeric(14,3);
ALTER TABLE production_plans ALTER COLUMN qty TYPE numeric(14,3);
