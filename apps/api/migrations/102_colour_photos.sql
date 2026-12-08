-- A photo can belong to one colour of a product (the photo you add with "Add a color").
ALTER TABLE product_images ADD COLUMN colour_id uuid;
CREATE INDEX product_images_colour_idx ON product_images (team_id, product_id, colour_id) WHERE colour_id IS NOT NULL;
