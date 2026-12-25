-- A person's own mobile number, editable from My account. Existing users keep an empty number.
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone text NOT NULL DEFAULT '';
