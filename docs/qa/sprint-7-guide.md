# Sprint 7 · Tests and QA guide (S7.4)

Test site: https://dhagabook-web.vercel.app (fake data only). Before you start: a team with a customer, a Cash account (Cash & bank page) and three old bills on the customer (Parties, the customer, **Add opening bill**: 2,000 on 1 Jan, 1,500 on 1 Feb, 3,000 on 1 Mar, all "To receive", GST).
If sign-ups are refused with "Too many attempts", wait one minute.

## BC1 · Receive ₹5,000 against 3 bills (S7-TC-01, S7-UAT-01)
1. Payments, **Receive payment**. Pick the customer, the Cash account, amount 5,000.
2. The table below the form shows how it will be applied: 2,000 to the oldest, 1,500 to the next, 1,500 to the third.
3. **Save**. The receipt page lists the same three lines; the number looks like `FT/RC/0001`. The customer's open bills now show only 1,500 left on the third bill.
4. Press Save twice, or save with a bad connection and retry: still one receipt.

## BC2 · Kasar (S7-TC-02, S7-UAT-01)
1. Receive 950 and enter Deduction 50, Kind **kasar**. Without a kind the form is refused.
2. The 1,000 bill is cleared. In the party's **Ledger** the receipt (950) and the kasar (50) are two separate lines; closing 0. The cash account only gained 950.

## BC3 · Advance used later
1. Receive 3,000 from a customer with no open bills: the receipt says "Advance kept for later 3,000".
2. Issue that customer an invoice for 2,000 (Sales). On the party's **Ledger** press **Apply advance**: the invoice is cleared and 1,000 of advance remains.

## BC4 · Ledger ties to the day book (S7-TC-04, S7-UAT-02)
1. Add an expense "Tea" 60 from Cash, and transfer 100 from Cash to a Bank account (Payments, **Expenses**).
2. **Day book** for today: the receipt (in), the expense (out) and the transfer (one out, one in, net 0). The balances on the Cash and bank page equal opening + all movements.
3. A party ledger's closing equals opening bills + invoices − credit notes − receipts − deductions.

## BC5 · Books never mix (S7-TC-05, S7-TC-03)
1. With the CH right, receive a payment in the **CH** book from a CH account: it clears only CH bills; the GST ageing and GST bills are unchanged. Using a GST account for a CH payment is refused.
2. A user without the CH right sees no CH book, no CH accounts or ledgers, and cannot make CH payments. Transfers between GST and CH accounts need the CH right.
3. Cancel a payment (reason needed): its bills are open again. Only a CH manager can cancel a CH payment; clerks cannot cancel payments.

## Automated coverage
| Id | Where | CI job |
|---|---|---|
| S7-AT-01 | apps/api/src/payments.int.test.ts "receive payment, oldest first" | integration |
| S7-AT-02 | same, "books stay apart" | integration |
| S7-AT-03 | same, "ledger invariants" (random scenarios) | integration |
| S7-AT-04 | e2e/tests/payments.spec.ts (oldest-first preview, deduction, retry key, no CH, ledger, cancel, day book, axe) | Playwright |

## Known gaps (carried forward)
- The ledger invariant test runs 12 random scenarios per CI run (not 1,000) to keep CI fast.
- Vendor payments work against opening payables only until purchase bills arrive in Sprint 10.
- The day book shows cash and bank movements, not sales on credit (nothing moved). A fuller voucher day book comes with reports (Sprint 12).
- No printing of receipts yet; share text and PDF arrive with the worker queue in Sprint 8.
