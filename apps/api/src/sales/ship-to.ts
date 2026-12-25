import type { ShipTo } from "@dhagabook/shared";

/** The delivery address of a document in one line, "" when it is the billing address. `ship` is the document's own choice (jsonb), `p` the parties alias. */
export const deliverySql = (ship: string, p = "p") => `CASE WHEN ${ship} IS NOT NULL THEN CASE WHEN (${ship}->>'main')::boolean THEN '' ELSE concat_ws(', ', nullif(${ship}->>'address', ''), nullif(${ship}->>'city', ''), nullif(${ship}->>'pincode', '')) END
  WHEN ${p}.delivery_address <> '' AND ${p}.delivery_address <> concat_ws(', ', nullif(${p}.address, ''), nullif(${p}.city, '')) THEN ${p}.delivery_address ELSE '' END`;
export const shipJson = (x: ShipTo | null | undefined) => (x ? JSON.stringify(x) : null);
