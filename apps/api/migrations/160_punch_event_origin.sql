-- Where a shop-link punch came from, so a leaked link can be traced.
ALTER TABLE attendance_events ADD COLUMN ip text, ADD COLUMN device text;
