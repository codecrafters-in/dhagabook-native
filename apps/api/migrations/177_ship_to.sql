-- Where the goods of this one document go: a shop, a godown, or {"main": true} for the billing address.
-- NULL (every older document) keeps following the delivery address written on the customer.
ALTER TABLE sales_docs ADD COLUMN IF NOT EXISTS ship_to jsonb;
ALTER TABLE delivery_challans ADD COLUMN IF NOT EXISTS ship_to jsonb;
