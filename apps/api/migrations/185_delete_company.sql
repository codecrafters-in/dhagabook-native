-- Deleting an account also deletes the companies that person owns. Only the owner can, and only while acting as that company;
-- everything under it goes with it, because every company table points at teams with ON DELETE CASCADE.
DROP POLICY IF EXISTS teams_delete ON teams;
CREATE POLICY teams_delete ON teams FOR DELETE USING (id = app_tid() AND owner_id = app_uid());
GRANT DELETE ON teams TO app_user;
