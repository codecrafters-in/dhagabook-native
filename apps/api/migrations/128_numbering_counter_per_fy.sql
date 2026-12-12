-- One counter per series AND financial year, so an invoice dated in another year takes its own year's series (FT/27-28/0001 for 1 Apr 2027)
-- without touching the current year's counter. Series that do not reset each year (or whose pattern has no {FY} in it, where a restart would repeat numbers) keep a single counter under the empty year.
CREATE TABLE IF NOT EXISTS numbering_counters (
  team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  series_id uuid NOT NULL REFERENCES numbering_series(id) ON DELETE CASCADE,
  fy text NOT NULL DEFAULT '',
  counter int NOT NULL DEFAULT 0,
  PRIMARY KEY (series_id, fy));

ALTER TABLE numbering_counters ENABLE ROW LEVEL SECURITY;
ALTER TABLE numbering_counters FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS numbering_counters_tenant ON numbering_counters;
-- The series' own policy (CH series hidden without the CH right) applies inside the subquery.
CREATE POLICY numbering_counters_tenant ON numbering_counters
  USING (team_id = app_tid() AND EXISTS (SELECT 1 FROM numbering_series s WHERE s.id = series_id))
  WITH CHECK (team_id = app_tid() AND EXISTS (SELECT 1 FROM numbering_series s WHERE s.id = series_id));
GRANT SELECT, INSERT, UPDATE, DELETE ON numbering_counters TO app_user;

-- Keep today's numbers: the counter each series holds now becomes the counter of the year it was last used in.
INSERT INTO numbering_counters (team_id, series_id, fy, counter)
SELECT team_id, id, CASE WHEN reset_fy AND pattern LIKE '%{FY}%' THEN fy ELSE '' END, counter FROM numbering_series WHERE counter > 0
ON CONFLICT DO NOTHING;
