/** The short unit of a product ("m", "kg", "pcs"), given a `units u` row joined as u. */
export const UNIT_SQL = `CASE WHEN lower(u.name) IN ('meter', 'metre', 'mtr', 'm') OR upper(u.code) = 'MTR' THEN 'm' WHEN lower(u.name) IN ('kg', 'kilogram') OR upper(u.code) = 'KG' THEN 'kg' ELSE lower(coalesce(nullif(u.code, ''), u.name, '')) END`;
