-- Profile photo for the person's own account: a small JPG or PNG kept as a data URL (the API caps the size at 200 KB before encoding).
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar text CHECK (avatar IS NULL OR length(avatar) <= 280000);
