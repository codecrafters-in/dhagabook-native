-- Every company can take money from the first bill: those with no account in the normal book get a "Cash" account.
-- Names are unique in a company, so one whose second book already uses "Cash" gets "Cash in hand".
-- app_owner is held by row level security too and would see no companies here, so the force is lifted for this one
-- statement and put back in the same transaction.
ALTER TABLE teams NO FORCE ROW LEVEL SECURITY;
ALTER TABLE accounts NO FORCE ROW LEVEL SECURITY;
INSERT INTO accounts (team_id, name, kind, book)
SELECT t.id, CASE WHEN EXISTS (SELECT 1 FROM accounts x WHERE x.team_id = t.id AND lower(x.name) = 'cash') THEN 'Cash in hand' ELSE 'Cash' END, 'cash', 'gst'
FROM teams t WHERE NOT EXISTS (SELECT 1 FROM accounts x WHERE x.team_id = t.id AND x.book = 'gst')
ON CONFLICT DO NOTHING;
ALTER TABLE accounts FORCE ROW LEVEL SECURITY;
ALTER TABLE teams FORCE ROW LEVEL SECURITY;
