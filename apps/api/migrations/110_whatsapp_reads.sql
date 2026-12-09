-- When each chat was last opened by the team, so unread replies can be counted.
CREATE TABLE whatsapp_reads (
  team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE, peer text NOT NULL, last_read_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (team_id, peer));
ALTER TABLE whatsapp_reads ENABLE ROW LEVEL SECURITY;
ALTER TABLE whatsapp_reads FORCE ROW LEVEL SECURITY;
CREATE POLICY whatsapp_reads_tenant ON whatsapp_reads USING (team_id = app_tid()) WITH CHECK (team_id = app_tid());
