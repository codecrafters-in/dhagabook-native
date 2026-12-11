-- An owner can switch the CH (second book) off for the whole team. Nothing is deleted: its rows are only hidden, and switching it on again brings them back.
ALTER TABLE teams ADD COLUMN IF NOT EXISTS ch_enabled boolean NOT NULL DEFAULT true;
