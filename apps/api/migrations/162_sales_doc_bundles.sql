-- Bundles chosen on a document, kept so it can show and print one row per bundle. The goods themselves stay in sales_lines.
ALTER TABLE sales_docs ADD COLUMN bundles jsonb NOT NULL DEFAULT '[]'::jsonb;
