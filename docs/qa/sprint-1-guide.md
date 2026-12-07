# Sprint 1 · Tests and QA guide (S1.6)

Test site: web https://dhagabook-web.vercel.app · API https://dhagabook-api.vercel.app (free test hosting, fake data only).
There is no mail provider yet. Codes and invite links appear at **/mailbox** (type the email address). Use made-up addresses such as `tester1@example.com`.

## BC1 · Sign up and create a team (S1-UAT-01 part 1, S1-TC-01)
1. Open /signup, enter name, email, password of 10+ characters, press **Create account**.
2. You see "Create your team". Enter "Tulsi Textiles", press **Create team**.
   - Expected: the home screen titled **Tulsi Textiles** with the badge *Owner*.
3. Sign up again with the same email in a private window. Expected: a clear error, no new account.
4. Press **Send code** on the "Verify your email" card, open /mailbox, copy the 6-digit code, enter it at /verify-email. Expected: back on home, the card is gone.
5. Sign out, then sign in with **Email code** (code from /mailbox). Expected: you are in.

## BC2 · Invite and accept (S1-UAT-01 part 2, S1-TC-05, S1-TC-06)
1. As owner open **Team**, invite `clerk1@example.com` as *salesperson*.
2. Open /mailbox for that address, copy the invite link.
3. In a second browser (phone size if you can) sign up as `clerk1@example.com`, create any team, verify the email as in BC1.
4. Open the invite link, press **Accept invite**. Expected: you are in "Tulsi Textiles" as *salesperson*; the owner's Team page lists you.
5. A third person (`other@example.com`, verified) opens the same link. Expected: "Invite not found".
6. Owner presses **Remove** next to the clerk. Expected: the clerk's next click returns to the team picker, never to Tulsi data.

## BC3 · Two teams never see each other (S1-UAT-02, S1-TC-07)
1. Sign up as `owner2@example.com`, create team "Rangoli Textiles".
2. Expected: Team page lists only you. Nothing from Tulsi appears anywhere.
3. Automated proof: `npm run test:int -w @dhagabook/api` replays every team route with team A's token against team B's ids and expects 404 (S1-AT-02), plus raw SQL as `app_user` returning 0 rows (S1-AT-03).

## Also check
- Five wrong passwords lock the account for 15 minutes (S1-TC-02). Security page lists devices; **Sign out everywhere** ends all of them.
- Phone width (360px): no sideways scroll, bottom tab bar works.

## Automated coverage
| Id | Where | CI job |
|---|---|---|
| S1-AT-01 | apps/api/src/auth.int.test.ts, teams.int.test.ts | integration |
| S1-AT-02 | apps/api/src/cross-tenant.int.test.ts | integration |
| S1-AT-03 | apps/api/src/rls.sql.int.test.ts, packages/testing | integration |
| S1-AT-05 | apps/api/src/rate-limit.int.test.ts | integration |
| S1-AT-06 | e2e/tests/auth.spec.ts | Playwright |

## Known gaps (carried to later sprints)
- Real email sending (provider + queue). The test mailbox must stay off in production (`DEV_MAILBOX` unset).
- Tokens live in browser storage during the test phase; move to httpOnly cookies behind a same-site proxy before customers.
- Mobile (Expo) sign-in screens arrive in S9.
