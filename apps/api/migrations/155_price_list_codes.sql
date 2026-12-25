-- link-026: a price list is tied to a product price by its price code. Lists named Wholesaler, Lowest and Retailer get
-- their code, and the product's wholesale, lowest and MRP prices are copied into the list (only where the list has no price yet),
-- so a customer on a list is charged the list price and not MRP silently.
UPDATE pricelists SET price_code = 'wholesale' WHERE price_code = '' AND lower(name) LIKE '%wholesal%';
UPDATE pricelists SET price_code = 'lowest' WHERE price_code = '' AND lower(name) LIKE '%lowest%';
UPDATE pricelists SET price_code = 'retail' WHERE price_code = '' AND lower(name) LIKE '%retail%';
INSERT INTO pricelist_items (team_id, pricelist_id, product_id, price)
  SELECT pl.team_id, pl.id, pr.id, pr.price_wholesale FROM pricelists pl JOIN products pr ON pr.team_id = pl.team_id
  WHERE pl.price_code = 'wholesale' AND pr.price_wholesale > 0 ON CONFLICT DO NOTHING;
INSERT INTO pricelist_items (team_id, pricelist_id, product_id, price)
  SELECT pl.team_id, pl.id, pr.id, pr.price_lowest FROM pricelists pl JOIN products pr ON pr.team_id = pl.team_id
  WHERE pl.price_code = 'lowest' AND pr.price_lowest > 0 ON CONFLICT DO NOTHING;
INSERT INTO pricelist_items (team_id, pricelist_id, product_id, price)
  SELECT pl.team_id, pl.id, pr.id, pr.mrp FROM pricelists pl JOIN products pr ON pr.team_id = pl.team_id
  WHERE pl.price_code = 'retail' AND pr.mrp > 0 ON CONFLICT DO NOTHING;
