-- The agent of a sale is decided once, when the document is made, and stored on it (agent_id NULL = Direct sale, nobody earns commission).
-- Until now an invoice with no agent silently fell back to its customer's CURRENT agent when commission was earned. Keep what those
-- documents already did: copy the customer's agent onto quotations, orders and invoices that have none, with that agent's own rate.
-- Re-running is harmless (only rows still without an agent are touched).
UPDATE sales_docs d
   SET agent_id = c.agent_id, agent_commission_pct = a.commission_rate
  FROM parties c JOIN parties a ON a.id = c.agent_id AND a.team_id = c.team_id AND a.is_agent
 WHERE c.id = d.party_id AND d.team_id = c.team_id
   AND d.kind IN ('quotation','order','invoice') AND d.agent_id IS NULL AND d.status <> 'cancelled' AND d.book = 'gst';
