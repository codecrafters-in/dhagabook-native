-- S8: audit trail of sensitive actions (cancellations, credit notes, settings that change what the books allow).
CREATE TABLE audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE, user_id uuid,
  book text NOT NULL DEFAULT 'gst' CHECK (book IN ('gst','ch')), action text NOT NULL, entity text NOT NULL, entity_id text NOT NULL DEFAULT '', detail text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE INDEX audit_log_list_idx ON audit_log (team_id, created_at DESC, id DESC);
ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY; ALTER TABLE audit_log FORCE ROW LEVEL SECURITY;
CREATE POLICY audit_log_tenant ON audit_log USING (team_id = app_tid() AND (book = 'gst' OR app_ch())) WITH CHECK (team_id = app_tid() AND (book = 'gst' OR app_ch()));
-- Append-only, like the stock ledger.
CREATE TRIGGER audit_log_immutable BEFORE UPDATE OR DELETE ON audit_log FOR EACH ROW WHEN (pg_trigger_depth() = 0) EXECUTE FUNCTION stock_ledger_immutable();
