-- Stock count: remember which rolls were scanned into a line (a roll is counted once, at its length), and allow an open count to be discarded.
ALTER TABLE IF EXISTS stock_count_lines ADD COLUMN IF NOT EXISTS scanned_rolls text[] NOT NULL DEFAULT '{}';
ALTER TABLE IF EXISTS stock_counts DROP CONSTRAINT IF EXISTS stock_counts_status_check;
ALTER TABLE IF EXISTS stock_counts ADD CONSTRAINT stock_counts_status_check CHECK (status IN ('open','posted','cancelled'));

-- Job work: the job charge of each delivery becomes a payable to the vendor (an opening_bills row); remember which one so cancelling can take it back.
ALTER TABLE IF EXISTS job_work_receipts ADD COLUMN IF NOT EXISTS opening_bill_id uuid;
