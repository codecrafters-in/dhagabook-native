-- One photo per bundle (a new upload replaces it). Read through a signed public link, like product photos.
CREATE TABLE bundle_images (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  bundle_id uuid NOT NULL, width int NOT NULL, height int NOT NULL,
  large bytea NOT NULL, thumb bytea NOT NULL, lqip text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (team_id, id), UNIQUE (team_id, bundle_id),
  FOREIGN KEY (team_id, bundle_id) REFERENCES bundles (team_id, id) ON DELETE CASCADE);
ALTER TABLE bundle_images ENABLE ROW LEVEL SECURITY; ALTER TABLE bundle_images FORCE ROW LEVEL SECURITY;
CREATE POLICY bundle_images_tenant ON bundle_images USING (team_id = app_tid()) WITH CHECK (team_id = app_tid());
CREATE POLICY bundle_images_public_read ON bundle_images FOR SELECT USING (id = app_image_id());
