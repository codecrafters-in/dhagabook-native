-- Test-phase mailbox. Only written when DEV_MAILBOX=true (never in production); lets testers read codes and invite links
-- without a mail provider. Not team data, so no team_id / RLS (same class as otp_codes).
CREATE TABLE dev_mail (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  to_email text NOT NULL,
  subject text NOT NULL,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX dev_mail_to_idx ON dev_mail (lower(to_email), created_at DESC);
