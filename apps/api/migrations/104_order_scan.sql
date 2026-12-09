-- Packing and delivery of an order are counted piece by piece (scanned), per line.
ALTER TABLE sales_lines ADD COLUMN packed int NOT NULL DEFAULT 0 CHECK (packed >= 0), ADD COLUMN delivered int NOT NULL DEFAULT 0 CHECK (delivered >= 0);
