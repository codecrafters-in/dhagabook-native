# Sprint 6 · Tests and QA guide (S6.7)

Test site: https://dhagabook-web.vercel.app (fake data only). Before you start: a team with one design (sizes S, M) and some stock (Stock, Adjust, 100 pieces each), and one customer in Parties. To try CH, the signed-in owner already has the CH right.
If sign-ups are refused with "Too many attempts", wait one minute.

## BC1 · GST invoice (S6-TC-06, S6-UAT-01)
1. Sales, **New invoice**. Pick the customer, add the design (search "K-1"), set quantity 10 and rate 1000, tax 5%.
2. The totals update at once: Subtotal 10,000.00, Tax 500.00, Total 10,500.00. Nothing has been sent to the server yet.
3. **Issue invoice**. The invoice page shows a number like `FT/26-27/0001`, CGST 250 and SGST 250 (IGST instead when the customer is in another state), and the stock page shows 10 fewer pieces.
4. Press the button twice quickly, or lose the connection and press again: still one invoice.

## BC2 · CH bill (S6-TC-04)
1. New invoice, Book **CH (no tax)**. The bill has no tax and no round off, a number like `CHB/0001`, and takes stock out.
2. Open it, **Cancel**: it asks for a reason (3 letters at least). Only an owner or a CH manager can cancel a CH bill.

## BC3 · Split 60/40 (S6-TC-01, S6-UAT-01)
1. New invoice, quantity 10, rate 1000, tax 5%, **CH share % = 40**.
2. The form shows "GST bill total 6,300.00" and "CH bill 4,000.00".
3. Issue. The GST invoice has subtotal 6,000, tax 300; **Linked documents** lists the CH bill with 4,000 and no tax. Stock fell by 10 once, not twice.
4. Try to cancel the GST invoice: refused, "Cancel the CH bill first". Cancel the CH bill (reason), then the GST invoice: the stock comes back.
5. **Print** shows the GST invoice and the CH bill, one per page; the browser's Print can save it as PDF. **WhatsApp** opens WhatsApp with the document number and total.
6. Quotation → **Convert to order** → edit the quantity (Edit) → **Make invoice** (pick the godown). The order is then locked.

## BC4 · Credit note (S6-UAT-02)
1. Open a split invoice, **Credit note**, enter 2 in Returned, reason "returned", keep "Put the pieces back in stock" ticked.
2. A credit note is created for the GST part (1,200 + 60 tax = 1,260) and a mirror credit note for the CH part (800). Stock goes up by 2.
3. Credit more than was sold: refused with how many can still be credited. An invoice that has credit notes cannot be cancelled.

## BC5 · A clerk without the CH right sees only the GST part (S6-TC-04)
1. Invite a user as Salesperson. They see only GST documents. The split invoice shows no CH share. The Book and CH share fields are not offered. Opening the CH bill by its address says "not found".
2. They cannot issue a credit note for a split sale (needs the CH right) or cancel invoices.

## Automated coverage
| Id | Where | CI job |
|---|---|---|
| S6-AT-01 | packages/shared/src/sales.test.ts (random carts: total = Σ lines, tax halves, rounding; split parts add back) | unit |
| S6-AT-02 | apps/api/src/sales.int.test.ts "split order" | integration |
| S6-AT-03 | same, "same Idempotency-Key sent five times at once" | integration |
| S6-AT-04 | same, "20 invoices saved at once get distinct numbers with no gaps" | integration |
| S6-AT-05 | e2e/tests/sales.spec.ts (instant totals, retry with same key, split totals, clerk without CH, cancel reason, list) | Playwright |

## Known gaps (carried forward)
- S6-AT-06 PDF text snapshot: the print view uses the browser's Print to PDF; a server-side PDF in a worker arrives with the queue in Sprint 8. On-screen and printed totals come from the same data.
- Editing an issued invoice is not supported: cancel it and issue a new one, or use a credit note. (S6-TC-02 is covered for orders before invoicing.)
- Place of supply uses the company GSTIN state and the party's state; e-invoice/e-way come in Sprint 11.
- Email sharing, WhatsApp via the API (Meta) and the item picker's barcode scan arrive later.
