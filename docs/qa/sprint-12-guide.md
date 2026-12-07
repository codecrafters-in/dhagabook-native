# Sprint 12 · Tests and QA guide (S12)

Test site: https://dhagabook-web.vercel.app (fake data only). Use a team that already has sales, a payment, and (for the CH cases) the CH right.

## BC1 · Dashboard figures match the books
1. Open **Home**. You see Sales today, Sales this month, To receive, To pay, Cash and bank, a 30-day line, and Best sellers this month.
2. Check: Sales today = today's invoices − credit notes (GST: before the CH share). To receive = the **Ageing** report's total for receivables. Cash and bank = the balances on **Expenses** (Cash, bank and expenses).
3. If any item has negative stock, a warning links to Stock.

## BC2 · Books switch
1. With the CH right, press **GST / CH / Both** on Home: GST never includes CH figures, CH shows only the CH share bills and CH cash, Both adds them.
2. A user without the CH right has no switch and sees GST figures only.

## BC3 · Sales by design, colour, size and customer
1. **Reports**, choose a period. Each tab lists pieces and amount before tax. The totals of the four tabs are equal for the same period and book.
2. **Export CSV** downloads a file that opens in Excel. A name that starts with = + - or @ is prefixed so Excel does not run it as a formula.

## BC4 · Stock summary
1. **Reports, Stock summary** shows pieces per design with one column per godown and a total; the total matches Stock.

## Automated coverage
| Id | Where | CI job |
|---|---|---|
| S12-AT-01 | apps/api/src/reports.int.test.ts (dashboard = invoices − credit notes, receivable = ageing, cash = balances, books switch, four breakdowns equal, stock summary, no-CH member) | integration |
| S12-AT-02 | e2e/tests/reports.spec.ts (figures, books switch, CSV, stock summary, axe) | Playwright |
| Live check | e2e/live/live-flow.spec.ts: real browser on the live site: sign up, stock, split invoice, receipt, ledger, isolation (run by hand) | manual |

## Known gaps (carried forward)
- Exports are CSV only (Excel opens them). Native XLSX and PDF export, and a background job for 100,000-row exports, arrive with the worker queue.
- The dashboard has no custom date range and no widgets to rearrange.
