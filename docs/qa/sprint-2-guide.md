# Sprint 2 · Tests and QA guide (S2.7)

Test site: https://dhagabook-web.vercel.app (fake data only). Codes and invite links are read at **/mailbox**.
Use new made-up addresses. If sign-ups are refused with "Too many attempts", wait one minute.

## BC1 · A clerk without the CH right never sees CH (S2-TC-01, S2-TC-02, S2-UAT-02)
1. Owner signs up, creates "Women Wear Co", verifies the email.
2. Owner invites `clerk@example.com` as *salesperson* (Team page). The clerk signs up, verifies, opens the invite link, accepts.
3. As the clerk: the menu shows Home, Team, Security only. **Settings and CH book are missing.** Open `/app/settings/company` directly: "You do not have access to settings." Open `/app/ch`: a 404 page.
4. As the owner, on **Team**, tick **CH access** for the clerk. Reload as the clerk: **CH book** appears and its page lists the CH numbering. Settings stays hidden.
5. Tick **CH manager** instead of CH access: CH access ticks itself and cannot be cleared while CH manager is on.

## BC2 · Customise sizes and categories for one team only (S2-TC-03, S2-TC-04, S2-UAT-01)
1. Owner of "Women Wear Co": Settings, Categories: delete **Male**. Sizes: delete **40** and **42**, add **3XL** (it appears at the end).
2. Archive size **XXL** (it leaves the list; "Show archived" brings it back with Restore).
3. A second owner signs up with a new team: their Categories still list Male, Female, Kids and their sizes still include 40 and 42.
4. Once products exist (Sprint 3): deleting a size used by a product is refused with the message "…is used by products. Archive it instead…". Archiving works. (Automated now with a stand-in table: S2-AT-04.)
5. Try two sizes with the same name (different case): refused.

## BC3 · Right-to-left screens mirror correctly (S2-TC-06)
1. Pick **العربية** in the Language list (bottom of the menu, or top bar on a phone).
2. Expected: text right-to-left, menu on the **right** edge, buttons and arrows mirrored, no sideways scrolling. Check Home, Settings, Team.
3. Hindi and Gujarati change the menu and main headings; other text stays English for now.

## Also check
- Numbering (Settings, Numbering): invoice shows `FT/{FY}/{####}` with a preview like FT/26-27/0001; a pattern without `{####}` is refused. The CH series appear only for members with CH access.
- Company: GSTIN of the wrong length is refused; saving shows "Saved".
- Salesperson/staff can read lists but cannot edit them (buttons absent, API answers 403).

## Automated coverage
| Id | Where | CI job |
|---|---|---|
| S2-AT-01 | apps/api/src/settings.int.test.ts "every route that declares a permission…" | integration |
| S2-AT-02 | same file, CH tests (API 404 + raw SQL as app_user) | integration |
| S2-AT-03 | same file, seed template tests | integration |
| S2-AT-04 | same file, customise masters tests | integration |
| S2-AT-05 | e2e/tests/settings.spec.ts (RTL layout, axe, overflow) | Playwright |
| S2-AT-06 | packages/shared/src/numbering.test.ts + numbering integration test | unit, integration |

## Known gaps (carried forward)
- The seed runs inside team creation, not as a background job; move to the queue when BullMQ arrives (S8).
- Teams created before Sprint 2 have empty lists (test data only).
- Logo and print look (SetBranding) and the one-month-per-year numbering preview use defaults; branding comes with printing in S6.
- Only the menus and main headings are translated; full translation is done as screens stabilise.
