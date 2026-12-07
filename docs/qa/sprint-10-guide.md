# Sprint 10 · Tests and QA guide (purchase)

Purchase mirrors sales: the vendor's bill brings stock in, you pay the vendor oldest-first, and a debit note sends goods back.

## BC1 · GST purchase bill brings stock in (S10-TC-01, S10-AT-01)
1. **Purchase → New bill**. Pick a vendor, type the vendor's bill number, choose the godown, add an item (the rate offered is your cost price) and a quantity of 10.
2. Save. The bill gets a number like FT/PB/26-27/0001, tax is CGST+SGST (or IGST for another state), and **Stock** shows +10 in that godown.
3. Saving twice after a network error makes one bill only (same Idempotency-Key).

## BC2 · Split purchase (S10-TC-02, S10-AT-02)
1. Enter the full amount with a CH percentage: a GST bill plus a CH bill are made as a pair; stock comes in once.
2. A member without the CH right does not see the CH part.

## BC3 · Pay the vendor oldest-first (S10-UAT-01, S10-AT-03)
1. **Payments → New**, type "Payment", pick the vendor: open bills are listed oldest-first and the money is applied in that order. Deductions and advances work as for receipts.
2. The vendor ledger and payable figure on the dashboard fall by the amount paid.

## BC4 · Debit note (S10-TC-03, S10-AT-04)
1. Open a bill, press **Debit note**, choose lines and quantity: stock goes out and the payable falls. The note is mirrored on the pair bill.
2. You cannot return more than was billed.

## BC5 · Cancel (S10-TC-04, S10-AT-05)
1. Cancel the CH part first; give a reason of 3+ characters. A bill cannot be cancelled once its pieces have been sold (stock would go negative) unless negative stock is allowed, or when it has debit notes.

## Automated coverage
| Id | Where | CI job |
|---|---|---|
| S10-AT-01..05 | apps/api/src/purchase.int.test.ts | integration |
| S10-AT-06 | e2e/tests/purchase.spec.ts (form, retry-safe save, debit note button, list, axe) | Playwright |

## Known gaps
- Agents and commission (rules, earned-as-paid, payouts, statement) are not built yet.
- Purchase orders / goods-received flow: only direct bills.
