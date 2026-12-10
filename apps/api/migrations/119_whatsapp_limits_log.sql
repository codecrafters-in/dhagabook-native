-- Sending limits (follow Meta's policy), a searchable message log, and per-template variable settings for sending from documents.
ALTER TABLE whatsapp_messages ADD COLUMN template_name text NOT NULL DEFAULT '', ADD COLUMN error_code text NOT NULL DEFAULT '';
CREATE INDEX whatsapp_messages_status_idx ON whatsapp_messages (team_id, status, created_at DESC);
ALTER TABLE whatsapp_connections
  ADD COLUMN send_per_minute int NOT NULL DEFAULT 20 CHECK (send_per_minute BETWEEN 1 AND 80),
  ADD COLUMN daily_cap int NOT NULL DEFAULT 250 CHECK (daily_cap BETWEEN 1 AND 100000),
  ADD COLUMN tier_per_day int,
  ADD COLUMN quality text NOT NULL DEFAULT '';
ALTER TABLE whatsapp_templates
  ADD COLUMN var_map jsonb NOT NULL DEFAULT '[]',
  ADD COLUMN applies_to text[] NOT NULL DEFAULT '{}';
