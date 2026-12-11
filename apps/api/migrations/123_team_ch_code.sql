-- A code the owner must type to switch the CH book on or off, so an accidental key press changes nothing.
ALTER TABLE teams
  ADD COLUMN IF NOT EXISTS ch_code_hash text,
  ADD COLUMN IF NOT EXISTS ch_code_failed int NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS ch_code_locked_until timestamptz;
