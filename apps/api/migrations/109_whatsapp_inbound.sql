-- WhatsApp inbound: webhook settings per team, direction and delivery ticks on messages, opt-outs.
ALTER TABLE whatsapp_connections
  ADD COLUMN verify_token text NOT NULL DEFAULT '',
  ADD COLUMN app_secret_enc text NOT NULL DEFAULT '',
  ADD COLUMN waba_id text NOT NULL DEFAULT '';

ALTER TABLE whatsapp_messages DROP CONSTRAINT IF EXISTS whatsapp_messages_kind_check;
ALTER TABLE whatsapp_messages DROP CONSTRAINT IF EXISTS whatsapp_messages_status_check;
ALTER TABLE whatsapp_messages
  ADD COLUMN direction text NOT NULL DEFAULT 'out' CHECK (direction IN ('out','in')),
  ADD COLUMN peer text NOT NULL DEFAULT '',
  ADD COLUMN party_id uuid,
  ADD COLUMN media_id text,
  ADD COLUMN mime text NOT NULL DEFAULT '',
  ADD COLUMN filename text NOT NULL DEFAULT '',
  ADD COLUMN delivered_at timestamptz,
  ADD COLUMN read_at timestamptz;
UPDATE whatsapp_messages SET peer = to_number;
ALTER TABLE whatsapp_messages ALTER COLUMN to_number SET DEFAULT '';
ALTER TABLE whatsapp_messages
  ADD CONSTRAINT whatsapp_messages_kind_check CHECK (kind IN ('test','text','document','template','image','video','audio','sticker','location','contact','interactive','reaction','unknown')),
  ADD CONSTRAINT whatsapp_messages_status_check CHECK (status IN ('sent','delivered','read','failed','received'));
CREATE UNIQUE INDEX whatsapp_messages_waid_uq ON whatsapp_messages (team_id, wa_id) WHERE wa_id IS NOT NULL;
CREATE INDEX whatsapp_messages_peer_idx ON whatsapp_messages (team_id, peer, created_at DESC);

CREATE TABLE whatsapp_optouts (
  team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE, number text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (team_id, number));
ALTER TABLE whatsapp_optouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE whatsapp_optouts FORCE ROW LEVEL SECURITY;
CREATE POLICY whatsapp_optouts_tenant ON whatsapp_optouts USING (team_id = app_tid()) WITH CHECK (team_id = app_tid());
