CREATE TABLE whatsapp_broadcasts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  template_id uuid REFERENCES whatsapp_templates(id) ON DELETE SET NULL,
  template_name text NOT NULL DEFAULT '',
  vars jsonb NOT NULL DEFAULT '[]',
  audience jsonb NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','scheduled','sending','done','cancelled')),
  scheduled_at timestamptz,
  created_by uuid, created_at timestamptz NOT NULL DEFAULT now(), started_at timestamptz, finished_at timestamptz);
CREATE TABLE whatsapp_broadcast_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  broadcast_id uuid NOT NULL REFERENCES whatsapp_broadcasts(id) ON DELETE CASCADE,
  party_id uuid, party_name text NOT NULL DEFAULT '', peer text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sent','failed','skipped')),
  error text NOT NULL DEFAULT '', wa_id text, attempts int NOT NULL DEFAULT 0, sent_at timestamptz);
CREATE INDEX whatsapp_broadcast_items_idx ON whatsapp_broadcast_items (team_id, broadcast_id, status);
CREATE INDEX whatsapp_broadcasts_idx ON whatsapp_broadcasts (team_id, created_at DESC);
ALTER TABLE whatsapp_broadcasts ENABLE ROW LEVEL SECURITY; ALTER TABLE whatsapp_broadcasts FORCE ROW LEVEL SECURITY;
ALTER TABLE whatsapp_broadcast_items ENABLE ROW LEVEL SECURITY; ALTER TABLE whatsapp_broadcast_items FORCE ROW LEVEL SECURITY;
CREATE POLICY whatsapp_broadcasts_tenant ON whatsapp_broadcasts USING (team_id = app_tid()) WITH CHECK (team_id = app_tid());
CREATE POLICY whatsapp_broadcast_items_tenant ON whatsapp_broadcast_items USING (team_id = app_tid()) WITH CHECK (team_id = app_tid());
