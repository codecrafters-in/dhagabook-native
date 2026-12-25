-- A weekly-off weekday per employee (0 = Sunday .. 6 = Saturday), a half-day attendance mark, and half-days in payroll.
ALTER TABLE employees ADD COLUMN IF NOT EXISTS weekly_off smallint CHECK (weekly_off BETWEEN 0 AND 6);
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'attendance'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%mark%' AND pg_get_constraintdef(oid) NOT LIKE '%''H''%') THEN
    ALTER TABLE attendance DROP CONSTRAINT IF EXISTS attendance_mark_check;
    ALTER TABLE attendance ADD CONSTRAINT attendance_mark_check CHECK (mark IN ('P','L','W','A','H'));
  END IF;
END $$;
ALTER TABLE payroll_entries ALTER COLUMN days_paid TYPE numeric(5,1);
