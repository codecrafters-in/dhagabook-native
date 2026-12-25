-- A customer's usual transporter: prefilled on the invoice so it is not picked by hand every time.
ALTER TABLE parties ADD COLUMN IF NOT EXISTS transporter_id uuid;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'parties_transporter_fk') THEN
    ALTER TABLE parties ADD CONSTRAINT parties_transporter_fk FOREIGN KEY (team_id, transporter_id) REFERENCES parties (team_id, id);
  END IF;
END $$;
