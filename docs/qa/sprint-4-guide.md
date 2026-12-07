# Sprint 4 · Tests and QA guide (S4.7)

Test site: https://dhagabook-web.vercel.app (fake data only). Sign up with a made-up address. If sign-ups are refused with "Too many attempts", wait one minute.

## BC1 · Add a customer with a GSTIN (S4-TC-01, S4-TC-02, S4-UAT-01)
1. Parties, **New party**. Type Customer, name "Raj Textiles", phone, city Surat.
2. Type GSTIN `24AAAAA0000A1Z0`: a plain message says the GSTIN is wrong and Save is disabled. Use a valid GSTIN: it saves, and the detail page shows it.
3. Create another party with the same phone: a warning names the first party and offers **Save anyway**. Pressing it saves.
4. Mark a party as Agent, then pick it in another party's **Agent** box: results appear after you pause typing, arrow keys and Enter choose.

## BC2 · Load old dues from a file (S4-TC-03, S4-UAT-02)
1. Parties, **Import**, download the template, fill it with parties and openingAmount, openingType (receivable or payable), openingDate, book.
2. Choose the file. Progress counts in steps of 500. At the end: "N new, M updated, K opening bills added, X rows skipped", with each skipped row and its reason.
3. Open a party: "To receive" shows the old dues. **Ageing** shows the same party in the right bucket for the chosen date.
4. Add and remove an opening bill by hand on a party page.

## BC3 · A party never shows in another team (S4-TC-04, S4-AT-02)
1. Create a party in team A. Sign in as a user of team B: the party is not listed, search does not find it, and opening its address returns "not found".

## BC4 · CH opening balances stay hidden (S4-TC-05)
1. As the owner, add a CH opening bill to a party.
2. A member without the CH right sees only the GST dues, in the party page, ageing and totals.

## BC5 · Cash and bank (S4-TC-06)
1. **Cash & bank**, add "Cash in hand" (cash) with an opening balance, and a bank account. Archive one: it stays in the list greyed out.

## Automated coverage
| Id | Where | CI job |
|---|---|---|
| S4-AT-01 | apps/api/src/parties/parties.int.test.ts (CRUD, GSTIN, duplicate phone, openings, ageing, accounts, import) | integration |
| S4-AT-02 | apps/api/src/cross-tenant.int.test.ts (party routes) | integration |
| S4-AT-03 | e2e/tests/parties.spec.ts (skeleton, one search request, GSTIN message, save anyway, picker, opening bill, chunked import, axe) | Playwright |
| GSTIN | packages/shared/src/gstin.test.ts | unit |

## Known gaps (carried forward)
- Price lists can be chosen on a new party; editing a party's details after creating it is by archive/recreate until the edit form arrives with documents in Sprint 6.
- Import reads CSV only.
- Opening balances are shown per party; the full ledger arrives in Sprint 7.
