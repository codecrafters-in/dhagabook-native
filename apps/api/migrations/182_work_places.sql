-- Places staff may punch in from. A place names the roles that must be there (ready-made names or ids of own roles); one person can be set to a place, or freed, by name.
CREATE TABLE work_places (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  name text NOT NULL,
  lat double precision NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng double precision NOT NULL CHECK (lng BETWEEN -180 AND 180),
  radius_m int NOT NULL DEFAULT 500 CHECK (radius_m BETWEEN 100 AND 10000),
  roles text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (team_id, id)
);
CREATE UNIQUE INDEX work_places_name_key ON work_places (team_id, lower(name));
ALTER TABLE work_places ENABLE ROW LEVEL SECURITY; ALTER TABLE work_places FORCE ROW LEVEL SECURITY;
CREATE POLICY work_places_tenant ON work_places USING (team_id = app_tid()) WITH CHECK (team_id = app_tid());
GRANT SELECT, INSERT, UPDATE, DELETE ON work_places TO app_user;

ALTER TABLE employees ADD COLUMN work_place_id uuid, ADD COLUMN punch_anywhere boolean NOT NULL DEFAULT false;
ALTER TABLE employees ADD CONSTRAINT employees_work_place_fk FOREIGN KEY (team_id, work_place_id) REFERENCES work_places (team_id, id) ON DELETE SET NULL (work_place_id);

-- Where each punch was made. `place` is the name at that moment, so renaming or deleting a place does not change the past.
ALTER TABLE attendance_events ADD COLUMN lat double precision, ADD COLUMN lng double precision, ADD COLUMN accuracy_m int, ADD COLUMN place text, ADD COLUMN distance_m int, ADD COLUMN inside boolean;
