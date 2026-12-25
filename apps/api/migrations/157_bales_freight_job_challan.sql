-- Dispatch details on the invoice that the challan prints: bales or thaan count and freight terms.
ALTER TABLE sales_docs ADD COLUMN IF NOT EXISTS bales int NOT NULL DEFAULT 0 CHECK (bales >= 0);
ALTER TABLE sales_docs ADD COLUMN IF NOT EXISTS freight_terms text NOT NULL DEFAULT '' CHECK (freight_terms IN ('', 'paid', 'to_pay', 'included'));

-- Job work challan: its own number from the Challan series (Rule 55) and any further items sent on the same challan.
ALTER TABLE job_works ADD COLUMN IF NOT EXISTS challan_no text;
ALTER TABLE job_works ADD COLUMN IF NOT EXISTS extra_items jsonb NOT NULL DEFAULT '[]'::jsonb;
