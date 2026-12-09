-- WhatsApp Cloud API connection per team (the access token is stored encrypted) and a log of what was sent.
CREATE TABLE whatsapp_connections (
  team_id uuid PRIMARY KEY REFERENCES teams(id) ON DELETE CASCADE, phone_number_id text NOT NULL, token_enc text NOT NULL,
  display_number text NOT NULL DEFAULT '', verified_name text NOT NULL DEFAULT '', connected_by uuid, connected_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE whatsapp_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  to_number text NOT NULL, kind text NOT NULL CHECK (kind IN ('test','text','document')), body text NOT NULL DEFAULT '', wa_id text, status text NOT NULL CHECK (status IN ('sent','failed')),
  error text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE INDEX whatsapp_messages_idx ON whatsapp_messages (team_id, created_at DESC);
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['whatsapp_connections','whatsapp_messages'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I USING (team_id = app_tid()) WITH CHECK (team_id = app_tid())', t || '_tenant', t);
  END LOOP;
END $$;
