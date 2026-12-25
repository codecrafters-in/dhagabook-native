-- Job work: finished quantity may be fractional (dyed fabric comes back in metres) and the challan carries the vehicle.
ALTER TABLE job_work_receipts ALTER COLUMN pieces TYPE numeric(14,3);
ALTER TABLE job_works ADD COLUMN IF NOT EXISTS vehicle_no text NOT NULL DEFAULT '';
