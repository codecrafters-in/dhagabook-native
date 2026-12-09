CREATE TABLE whatsapp_automation (
  team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  event text NOT NULL CHECK (event IN ('invoice_confirmed','payment_received','due_soon','overdue')),
  enabled boolean NOT NULL DEFAULT false,
  template_id uuid REFERENCES whatsapp_templates(id) ON DELETE SET NULL,
  days int NOT NULL DEFAULT 2 CHECK (days BETWEEN 1 AND 60),
  since timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (team_id, event));
CREATE TABLE whatsapp_queue (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  event text NOT NULL, ref text NOT NULL, peer text NOT NULL DEFAULT '', party_name text NOT NULL DEFAULT '',
  template_id uuid REFERENCES whatsapp_templates(id) ON DELETE SET NULL,
  vars jsonb NOT NULL DEFAULT '[]',
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sent','failed','skipped')),
  attempts int NOT NULL DEFAULT 0, error text NOT NULL DEFAULT '',
  run_after timestamptz NOT NULL DEFAULT now(), created_at timestamptz NOT NULL DEFAULT now(), done_at timestamptz,
  UNIQUE (team_id, event, ref));
CREATE INDEX whatsapp_queue_due_idx ON whatsapp_queue (team_id, status, run_after);
ALTER TABLE whatsapp_automation ENABLE ROW LEVEL SECURITY; ALTER TABLE whatsapp_automation FORCE ROW LEVEL SECURITY;
ALTER TABLE whatsapp_queue ENABLE ROW LEVEL SECURITY; ALTER TABLE whatsapp_queue FORCE ROW LEVEL SECURITY;
CREATE POLICY whatsapp_automation_tenant ON whatsapp_automation USING (team_id = app_tid()) WITH CHECK (team_id = app_tid());
CREATE POLICY whatsapp_queue_tenant ON whatsapp_queue USING (team_id = app_tid()) WITH CHECK (team_id = app_tid());
