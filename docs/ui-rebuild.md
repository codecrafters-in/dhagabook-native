# UI rebuild brief (read this first)

Goal: the web app must look and behave **exactly** like the design artifact "Dhagabook" (same menu, layout, spacing, colours, fields, labels, sample values for configurable masters). The user rejected the first UI ("not even 1% matching").

## Design sources (read-only, outside the repo)
- Static HTML of every screen: `/private/tmp/claude-501/s/133161464381/scratchpad/static/<Name>.html` (inline-styled; read the markup for exact field names, labels, order, column headings, sample values, tab names, button text).
- Screenshot of every screen at 1440px: `/private/tmp/claude-501/s/133161464381/scratchpad/shots/<Name>.png` (use the Read tool on it, compare with your own output).
- Original files: `.../scratchpad/claude-0/a/0000.../scratchpad/artifact-files/34e90ef4-7470-4a94-b0e3-f3f958ffea15/project/<Name>.dc.html` (includes hidden popovers/modals inside `<sc-if>`; read these for modal/drawer/dropdown content).
- Mobile screens (M_*) are NOT part of this job.

## Rules
1. Match the design pixel-for-pixel in structure: same page title, subtitle, buttons (text + order + style), filter pills, table columns, card titles, helper text, KPI tones. Copy text verbatim. Indian number format (`₹1,26,500`, use `inr()` in app/lib/money.ts).
2. Use the design-system components in `apps/web/app/components/ds.tsx` and classes in `apps/web/app/globals.css` (PageHead, Card, Kpi, Chip, Fld/Input/Sel/Area, Pills, Seg, TabsBar, Tbl, Btn/LinkBtn, Ico, Avatar, Swatch). If something is missing, add a small class to the END of globals.css under a comment with your area name, never edit the shell (components/shell.tsx, app/app/layout.tsx) or existing shared classes. Icons: add to `components/icons.ts` only by appending (copy the SVG path from the design).
3. Real data: wire to the real API (apps/api). If the design shows a field our backend lacks, add it properly (migration + zod schema in packages/shared + service + controller + integration test). Migration numbers: each agent has a reserved range (see prompt). Never fake data in the UI; empty state text instead.
4. Routes: the new URL map is fixed (see `MENU` in components/shell.tsx). Old routes (`/app/sales/*`, `/app/purchase/*`, `/app/daybook`, `/app/accounts`, `/app/ageing`, `/app/ch`) are replaced; delete the old page when its replacement works. Link only to routes in MENU or ones you create.
5. Keep what already works: permissions (`useSession().can`), CH (cash) book rules, idempotency keys, a11y (labels, aria, axe passes), RTL-safe CSS (logical properties).
6. Tests: update/add Playwright specs in `e2e/tests/` for your screens (API mocked via `page.route`, see existing specs), keep axe clean (no serious/critical). Old specs for replaced pages must be rewritten or deleted. Add integration tests for backend changes.
7. Visual check is mandatory: run your screens in Playwright with mocked API at 1440x900, save screenshots to `/private/tmp/claude-501/s/133161464381/scratchpad/mine/<Name>.png`, Read both images and fix differences (spacing, colours, wording) until they match. Also check 390px phone width for horizontal overflow.
8. Other agents work in the same working tree at the same time. Touch ONLY files you own. Do not run `git` commands that change the tree (no checkout/stash/commit/reset); the coordinator commits. Typecheck with `cd apps/web && npx tsc --noEmit -p . 2>&1 | grep -E "<your paths>"` (other areas may be mid-edit). Do not run the full test suite; run only your specs: `cd e2e && npx playwright test tests/<yours>.spec.ts --project=desktop` (needs `npx turbo build --filter=@dhagabook/web` first; if the build breaks because of another area, use `npm run dev -w @dhagabook/web` style dev server config if available, or report).
9. Token economy: be concise; no long explanations. Final reply: <=10 lines (what is done, what is not, files touched).

## Design tokens (already in globals.css)
bg #F4F8F5, ink #16302A, muted #52695F, line #DCE8E1, control border #C5D6CC, primary #0B6B52 (hover #084F3D), tint #E6F2EC / #CFE8DC, table head #F8FBF9. Radius: controls 12, cards 16, pills 999. Inter font. Controls min-height 44. KPI tones: green #DDF0E6, blue #E1EFF8, orange #FCE8DB, purple #E9E6F7, red #FADDE1, yellow #FBF0C9. Status pills: green/yellow/red/grey.
