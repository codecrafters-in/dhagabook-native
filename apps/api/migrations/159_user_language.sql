-- Language of the screens, saved per user so it follows them to every device. English until they choose.
ALTER TABLE users ADD COLUMN IF NOT EXISTS language text NOT NULL DEFAULT 'en' CHECK (language IN ('en', 'hi', 'gu'));
