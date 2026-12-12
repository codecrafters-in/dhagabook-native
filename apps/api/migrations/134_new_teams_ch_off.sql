-- New companies start with the CH (second) book switched off. Only the default changes: no existing team is touched.
ALTER TABLE teams ALTER COLUMN ch_enabled SET DEFAULT false;
