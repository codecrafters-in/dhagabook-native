-- The job charge on each delivery back from a job worker now carries its SAC, GST and TDS (the vendor ledger gets charge + GST - TDS).
ALTER TABLE job_work_receipts ADD COLUMN IF NOT EXISTS sac text NOT NULL DEFAULT '9988';
ALTER TABLE job_work_receipts ADD COLUMN IF NOT EXISTS gst_pct numeric(5,2) NOT NULL DEFAULT 0 CHECK (gst_pct BETWEEN 0 AND 40);
ALTER TABLE job_work_receipts ADD COLUMN IF NOT EXISTS gst_amount numeric(14,2) NOT NULL DEFAULT 0;
ALTER TABLE job_work_receipts ADD COLUMN IF NOT EXISTS tds_pct numeric(5,2) NOT NULL DEFAULT 0 CHECK (tds_pct BETWEEN 0 AND 30);
ALTER TABLE job_work_receipts ADD COLUMN IF NOT EXISTS tds_amount numeric(14,2) NOT NULL DEFAULT 0;

-- The signed QR text from the e-invoice portal (optional), printed as the QR on the invoice.
ALTER TABLE einvoice_requests ADD COLUMN IF NOT EXISTS signed_qr text NOT NULL DEFAULT '';
