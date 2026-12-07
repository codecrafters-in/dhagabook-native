# Sprint 5 · Tests and QA guide (S5.5)

Test site: https://dhagabook-web.vercel.app (fake data only). Sign up with a made-up address; a new team has one "Main godown". Add a second one in Settings, Godowns and shops (for example "Shop"). Create a design with a few sizes first (see Sprint 3).
If sign-ups are refused with "Too many attempts", wait one minute.

## BC1 · Transfer between two godowns (S5-TC-01, S5-UAT-02)
1. Stock, **Adjust**. Godown "Main godown". Find the design, press the size buttons you want, enter 100 for each. Save. Stock shows the pieces in Main godown.
2. Stock, **Transfer**. From Main godown to Shop. Add a size, quantity 50. Save.
3. Stock now shows 50 in Main godown and 50 in Shop (press a godown card to filter). History lists both documents; **View** shows the two sides (−50 and +50).
4. Try to transfer more than is there: refused with "Not enough stock … available, needed", and nothing changes. Choosing the same godown twice disables Save.

## BC2 · Stock count with variance (S5-UAT-01)
1. Stock, **Count**. Godown Shop. Add a size and type the number you actually counted (for example 4 less than the book).
2. Save. History shows a Count document: Book 50, Change −4. Stock now shows the counted quantity. Items you did not list are not touched.

## BC3 · Make 10 bundles, then open one (S5-TC-03)
1. Bundles, **New bundle**: name "Red set of 3", design, colour, pieces per size (for example S 1, M 1, L 1). A size the design does not have as a variant is refused.
2. Number of bundles 10, press **Make**. Pieces go down by 10 of each size and the bundle shows 10 on hand. Making more than the pieces allow is refused.
3. Number 1, press **Open**. One bundle becomes its pieces again (pieces +1 each, bundles 9).

## BC4 · Negative stock (S5-TC-01)
1. By default selling or removing more than the stock is refused. The owner can allow it with the setting (API `PUT /stock/settings`; a screen for it arrives in Sprint 6 with sales). A salesperson can view stock but not change it; Staff can adjust, transfer and count.

## BC5 · Two clerks at once (S5-TC-02)
1. Two people adjust the same item at the same moment: the final level equals the sum of both changes. (Proven by the automated test with 50 parallel requests.)

## Automated coverage
| Id | Where | CI job |
|---|---|---|
| S5-AT-01 | apps/api/src/stock.int.test.ts "50 parallel moves lose no update" and "opposite transfers do not deadlock" | integration |
| S5-AT-02 | same file, "stock report equals the sum of the ledger" and "ledger cannot be edited or deleted" | integration |
| S5-TC-03 | same file, bundles | integration |
| S5-AT-04 | e2e/tests/stock.spec.ts (totals, one search request, adjust, server reason, same godown, bundles, axe) | Playwright |

## Known gaps (carried forward)
- Sets (Kurta set sold per piece) and bundle label printing are not built yet; bundles here are make/open only. Selling a piece from a bundle arrives with sales in Sprint 6.
- Scanning (S5.4) is a mobile feature and moves to the mobile sprint (S9). Count and transfer are typed in on web for now.
- The negative-stock switch has an API but no settings screen yet.
- Stock is per godown only; value/cost reports arrive with reports (S12).
