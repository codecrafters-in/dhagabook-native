-- How much of each purchase-order line a vendor bill already covers (goods received by a receipt are billed later, never lost).
ALTER TABLE purchase_order_lines ADD COLUMN IF NOT EXISTS billed_qty int NOT NULL DEFAULT 0 CHECK (billed_qty >= 0);
-- Orders already billed before this column existed: the bill took in whatever was due, so they are billed in full.
UPDATE purchase_order_lines l SET billed_qty = l.received_qty FROM purchase_orders o WHERE o.id = l.po_id AND o.bill_id IS NOT NULL;

-- A refund is money given back for a credit note that exceeds what the party owed (or taken back for a debit note): a payment that settles no bill.
ALTER TABLE payments ADD COLUMN IF NOT EXISTS refund boolean NOT NULL DEFAULT false;
-- A cash account cannot be paid out below zero unless it is allowed to overdraw.
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS allow_overdraft boolean NOT NULL DEFAULT false;
