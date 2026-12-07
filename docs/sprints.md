# Dhagabook Native — Sprints, test cases, UAT, automated tests

Loaded into Odoo PMS project "Dhagabook Native" (id 13) by scripts/pms_load.py. Sprints are 2 weeks, S0 starts 7 Dec 2026. Artifact: https://claude.ai/artifact/V1dHhwqw8yufmcobzJsori

**ID scheme:** story `S3.2`, manual test case `S3-TC-05`, UAT `S3-UAT-02`, automated test `S3-AT-04` (file/suite named in brackets).
**Definition of Done (every story):** code merged, unit + integration tests, Playwright test if it has UI, cross-tenant test if it touches team data, UAT scenario written, CI green.
**Roles in UAT:** Owner (CH Manager), Clerk (CH, not manager), Staff (no CH), Accountant, Customer.
**Test data:** two teams, "Tulsi Textiles" (A) and "Rangoli Fabrics" (B), each with its own owner, clerk, staff.

---

## S0 · Setup
**Goal:** repo, tooling, CI and QA harness exist and run green on an empty app.
| Story | Build | How to test | Done when |
|---|---|---|---|
| S0.1 Monorepo | Turborepo + npm workspaces: apps/api, apps/web, apps/mobile, packages/shared, packages/ui | `npm run build` and `npm test` at root | All workspaces build |
| S0.2 Local infra | docker-compose: postgres 18 (`dhagabook_native`, roles `app_owner`/`app_user`), redis, pgbouncer, otel collector + Jaeger | `docker compose up`, `psql` as both roles | Services healthy; `app_user` has no BYPASSRLS |
| S0.3 CI skeleton | GitHub Actions: lint, typecheck, unit, build, gitleaks, npm audit, knip | Open a PR | Required checks block merge |
| S0.4 Design tokens | Extract colours, type, spacing, radius from the artifact into packages/ui | Compare against canvas screens | Web and mobile share one token file |
| S0.5 QA/UAT harness | Test-case and UAT register (this file's IDs) + Pass/Fail QA artifact template; Testcontainers helper; k6 and Playwright scaffolds | Run sample suite | Sample cases appear in QA artifact |
| S0.6 Tests and QA guide | BC list below | Run BC1–3 | All pass |

- **TC:** S0-TC-01 fresh clone → `docker compose up` → all healthy. S0-TC-02 `app_user` cannot disable RLS or read without a team. S0-TC-03 PR with a secret is blocked by gitleaks.
- **UAT:** S0-UAT-01 (developer) a new teammate sets up the project from the README in under 30 minutes.
- **Automated:** S0-AT-01 [ci.yml] lint/type/build. S0-AT-02 [infra/healthcheck.test] services reachable. S0-AT-03 [rls-coverage.test] fails if a table lacks `team_id` + policy (empty set passes).

## S1 · Auth, teams, isolation
**Goal:** sign up, create/join a team, and prove teams cannot see each other.
| Story | Build |
|---|---|
| S1.1 Sign up / sign in | Email + password (argon2id), OTP sign-in, forgot password (screens Main, LoginOtp, ForgotPassword, M_Login, M_Otp) |
| S1.2 Sessions | Short-lived JWT, rotating refresh token, device list, logout all, rate limit, lockout |
| S1.3 Teams | Create team, switch team, invite by email/link, accept, remove member, leave |
| S1.4 RLS core | `team_id` + FORCE RLS on all tables, per-request `SET LOCAL app.team_id/app.user_id`, fail closed |
| S1.5 Cross-tenant suite | Harness that replays every endpoint with team A's token on team B's IDs |
| S1.6 Tests and QA guide | BC1 sign up and create team; BC2 invite and accept; BC3 two teams never see each other |

- **TC:** S1-TC-01 sign up with valid/invalid/duplicate email. S1-TC-02 wrong password ×5 locks account. S1-TC-03 OTP expiry and reuse refused. S1-TC-04 refresh token rotation: old token rejected. S1-TC-05 invite for a different email cannot be accepted by another user. S1-TC-06 removed member's token stops working. S1-TC-07 user in two teams sees only the active team's data.
- **UAT:** S1-UAT-01 Owner signs up, creates "Tulsi Textiles", invites the clerk, clerk accepts on mobile. S1-UAT-02 Owner of Rangoli signs up and sees an empty workspace (nothing from Tulsi).
- **Automated:** S1-AT-01 [api/auth.e2e] flows. S1-AT-02 [api/rls.cross-tenant.e2e] A-token vs B-ID returns 404 on every route (auto-discovered from the router). S1-AT-03 [db/rls.sql.test] raw SQL as `app_user` without `app.team_id` returns 0 rows and cannot insert. S1-AT-04 [security/idor.test], S1-AT-05 [security/rate-limit.test], S1-AT-06 [web/auth.spec.ts Playwright].

## S2 · Roles, settings, masters
**Goal:** permissions including the CH right, team settings, numbering, RTL, and customisable sizes/colours/categories.
| Story | Build |
|---|---|
| S2.1 Roles and access | Owner, Manager, Salesperson, Accountant, Staff + per-module view/create/edit/delete; **CH** and **CH Manager** rights (SetRoles, SetUsers) |
| S2.2 Company, branding, numbering | Company details, logo, print look; numbering `FT/Q/`, `FT/26-27/0001`, `CHO/` with financial year reset (SetCompany, SetBranding, SetNumbering) |
| S2.3 Godowns/shops, units, taxes, payment terms | SetGodowns, SetUnits, SetTaxes (GST slabs), SetTerms |
| S2.4 Team template seed | On team creation, background job copies sizes (S–XXL, 38–46), colours, categories (Male/Female/Kids), units, GST rates |
| S2.5 Customise masters | Add, rename, reorder, archive, delete sizes/colours/categories; delete blocked only if in use (SetAttributes, Categories, Categories-New) |
| S2.6 Language and RTL | English/Hindi/Gujarati + one RTL language; logical CSS, `dir` flip, RN `I18nManager` (SetLanguage) |
| S2.7 Tests and QA guide | BC1 clerk without CH right never sees a CH row or menu; BC2 delete Male category in team A only; BC3 RTL screens mirror correctly |

- **TC:** S2-TC-01 Staff cannot open Settings. S2-TC-02 user without CH right: CH menu hidden, CH API returns 404 not 403. S2-TC-03 new team gets the seed; changing it does not touch other teams or the template. S2-TC-04 delete size "M" unused → gone; used → blocked with message, archive works. S2-TC-05 numbering continues after delete, resets on 1 April. S2-TC-06 switch to RTL, check Dashboard, Invoice form, tables.
- **UAT:** S2-UAT-01 Owner of a women's-wear shop deletes the Male category and sizes 40/42 and adds size 3XL, in under 5 minutes. S2-UAT-02 Owner gives the clerk CH rights but not CH Manager.
- **Automated:** S2-AT-01 [api/permissions.matrix.test] every route × every role. S2-AT-02 [api/ch-visibility.e2e] CH rows invisible without the right (API + RLS policy). S2-AT-03 [api/seed.test] idempotent seed. S2-AT-04 [api/masters-delete.test]. S2-AT-05 [web/rtl.spec.ts] screenshot diff, S2-AT-06 [shared/numbering.test].

## S3 · Products, designs, variants, images, labels
**Goal:** the catalogue, fast, with photos.
| Story | Build |
|---|---|
| S3.1 Products and designs | Product/design no., category, HSN, tax, unit; list (photo grid + list) with filters and debounced search (Products, Products-List, Products-ColorFilter) |
| S3.2 Variants | Size × colour matrix, SKU, EAN-13 per piece, unique per team (ProductDetail, AddColor) |
| S3.3 Images | Upload → worker converts to WebP/AVIF, thumbnails, CDN URLs, lazy load, blurhash placeholders |
| S3.4 Pricelists | Pricelist per customer, label price code (SetPricelist from Odoo module) |
| S3.5 Labels | Piece label 38×38, bundle label 75×50, barcode and QR print (BarcodePrint, QRPrint) |
| S3.6 Import | CSV/Excel import via background job (SetImport) |
| S3.7 Tests and QA guide | BC1 create design with 3 sizes × 4 colours; BC2 photo shows as WebP; BC3 import 5,000 products |

- **TC:** S3-TC-01 duplicate SKU in same team refused, allowed in another team. S3-TC-02 EAN-13 check digit valid and unique. S3-TC-03 upload 8 MB JPG: original archived, WebP/AVIF served, page weight under budget. S3-TC-04 search "kur" returns within 300 ms, one request per pause. S3-TC-05 list with 10,000 products scrolls smoothly, 50 per page. S3-TC-06 print 20 labels; text fits.
- **UAT:** S3-UAT-01 Clerk adds a new kurta design with photos from phone and prints piece labels. S3-UAT-02 Owner filters products by colour and category and shares a photo catalogue.
- **Automated:** S3-AT-01 [api/products.e2e] CRUD, cursor pagination. S3-AT-02 [api/n-plus-one.test] list endpoint ≤ 3 queries. S3-AT-03 [api/image-worker.test] WebP/AVIF produced. S3-AT-04 [web/catalog.spec.ts] skeleton, lazy images, virtual list. S3-AT-05 [lighthouse-ci] LCP/CLS budget. S3-AT-06 [api/import.test] 5k rows, errors reported per row.

## S4 · Parties and opening balances
| Story | Build |
|---|---|
| S4.1 Parties | Customers, vendors, agents, transporters; GSTIN validation; pricelist; agent link (PartyNew, PartyDetail) |
| S4.2 Autocomplete | Debounced party picker used by all documents |
| S4.3 Opening balances | Old dues as dated bills (GST and CH separately), cash in hand, bank balances, import |
| S4.4 Tests and QA guide | BC1 add customer with GSTIN; BC2 import old dues; BC3 party never leaks to team B |

- **TC:** S4-TC-01 invalid GSTIN refused (format and state code). S4-TC-02 merge/duplicate warning on same phone. S4-TC-03 opening dues appear on the right dates in ageing. S4-TC-04 CH opening hidden from users without CH.
- **UAT:** S4-UAT-01 Owner imports 200 customers with old dues and checks totals against the old book.
- **Automated:** S4-AT-01 [api/parties.e2e]. S4-AT-02 [shared/gstin.test]. S4-AT-03 [api/opening.test] totals tie to ledger. S4-AT-04 [cross-tenant auto suite covers new routes].

## S5 · Stock
| Story | Build |
|---|---|
| S5.1 Stock ledger | Append-only movements per godown; levels derived and cached (Stock) |
| S5.2 Adjust, transfer, count | Stock-Adjust, Transfers, StockCount with variance posting |
| S5.3 Bundles and sets | Design bundle = pieces × sizes; Make/Open; sets (Kurta set) selling per piece (Bundles) |
| S5.4 Scan | Barcode scan on mobile for count and transfer (M_Scan, M_Stock) |
| S5.5 Tests and QA guide | BC1 transfer between two godowns; BC2 count with variance; BC3 make 10 bundles then sell one piece |

- **TC:** S5-TC-01 negative stock blocked (setting). S5-TC-02 two clerks adjust the same variant concurrently: final level correct. S5-TC-03 make bundle consumes pieces; open restores. S5-TC-04 stock report equals ledger sum.
- **UAT:** S5-UAT-01 Godown staff counts a rack by scanning and posts variances. S5-UAT-02 Owner moves 50 pieces from godown to shop.
- **Automated:** S5-AT-01 [api/stock.concurrency.test] 50 parallel moves, no lost update. S5-AT-02 [api/stock-invariants.property.test] level = Σ movements. S5-AT-03 [mobile/maestro/scan.yaml].

## S6 · Sales (GST + CH + split)
| Story | Build |
|---|---|
| S6.1 Quotation → order → invoice | Statuses, convert, edit rules (Quotations, SalesOrders, InvoiceNew, ItemPicker) |
| S6.2 GST invoice | Tax by line, place of supply, rounding, numbering |
| S6.3 CH bill | No-tax bill in hidden CH book; cancel with reason (managers) |
| S6.4 Split order | Order with CH share %: GST invoice + CH bill kept in step; credit note mirrors; cancel CH before GST |
| S6.5 Print and share | PDF in worker, GST + CH in one PDF, WhatsApp/email share (InvoiceView, Share) |
| S6.6 Optimistic UI | Add/remove lines and status changes update instantly with rollback on error |
| S6.7 Tests and QA guide | BC1 GST invoice; BC2 CH bill; BC3 split 60/40; BC4 credit note; BC5 clerk without CH sees GST part only |

- **TC:** S6-TC-01 split 60/40 on ₹10,000 gives GST ₹6,000 + tax and CH ₹4,000 no tax. S6-TC-02 edit order qty → both documents update. S6-TC-03 duplicate click on Save creates one invoice. S6-TC-04 CH bill cancel needs manager and reason. S6-TC-05 numbering has no gaps under concurrent saves. S6-TC-06 PDF matches on-screen totals to the paisa.
- **UAT:** S6-UAT-01 Clerk sells 10 kurtas as a split order, prints, shares on WhatsApp. S6-UAT-02 Owner issues a credit note for 2 returned pieces; both books reduce.
- **Automated:** S6-AT-01 [api/tax.property.test] totals = Σ lines for random carts. S6-AT-02 [api/split-order.test]. S6-AT-03 [api/idempotency.test] same Idempotency-Key once. S6-AT-04 [api/numbering.concurrency.test]. S6-AT-05 [web/invoice.spec.ts] full flow + optimistic rollback. S6-AT-06 [api/pdf.test] snapshot of PDF text.

## S7 · Payments and accounts
| Story | Build |
|---|---|
| S7.1 Receive payment | One amount, oldest bills first, per-book (GST or CH, never together), deductions (Kasar, Vatav), advance as credit (Payments-New, M_Payment) |
| S7.2 Cash/bank, expenses, day book | CashBank, Expenses, DayBook, CH entries, transfers between books |
| S7.3 Ledger and ageing | Party ledger, receivable ageing, books switch GST/CH/Both (Ledger, ReportAgeing) |
| S7.4 Tests and QA guide | BC1 receive ₹5,000 against 3 bills; BC2 kasar; BC3 advance used later; BC4 ledger ties to day book |

- **TC:** S7-TC-01 ₹5,000 clears oldest bill fully then part of next. S7-TC-02 deduction posts on its own ledger line. S7-TC-03 payment cancel manager-only for CH. S7-TC-04 ledger closing = opening + bills − payments for 1,000 random scenarios. S7-TC-05 GST totals never include CH dues.
- **UAT:** S7-UAT-01 Clerk receives cash from a customer with 3 open bills and a ₹50 kasar. S7-UAT-02 Accountant closes the day: day book = cash in hand.
- **Automated:** S7-AT-01 [api/allocation.property.test]. S7-AT-02 [api/books-separation.test] GST journal never touches CH accounts. S7-AT-03 [api/ledger-invariants.test]. S7-AT-04 [web/payment.spec.ts].

## S8 · Performance, security, observability hardening
| Story | Build |
|---|---|
| S8.1 Web speed | Skeletons everywhere, virtualised lists, request dedupe, route splitting, lazy third-party scripts, self-hosted fonts |
| S8.2 API speed | Redis cache + invalidation, keyset pagination audit, index audit via EXPLAIN, PgBouncer, compression, ETag, timeouts on all outbound calls |
| S8.3 Observability | OpenTelemetry traces api→db→redis→queue, web-vitals RUM, Sentry, slow-query log |
| S8.4 Security | ZAP baseline, semgrep, dependency scan, CSP/Helmet, CORS, upload validation, audit log |
| S8.5 Load and slow-device | k6 (100 concurrent users per team × 20 teams), Lighthouse CI 4G + 4× CPU, real low-end Android run |
| S8.6 Tests and QA guide | BC1 p95 under target; BC2 no N+1; BC3 ZAP clean; BC4 usable on slow phone |

- **Targets (proposed):** API p95 < 200 ms for lists, < 400 ms for invoice save; LCP < 2.5 s on 4G; CLS < 0.1; initial JS per route < 170 KB gz.
- **TC:** S8-TC-01 cached masters stay fresh after edit. S8-TC-02 external API hang → timeout and queue retry. S8-TC-03 offline blip: UI keeps drafts. S8-TC-04 trace shows each stage of "save invoice".
- **UAT:** S8-UAT-01 Clerk on a ₹8,000 Android phone on 3G creates an invoice in under 2 minutes.
- **Automated:** S8-AT-01 [k6/mixed-load.js] thresholds gate release. S8-AT-02 [api/query-budget.test]. S8-AT-03 [lighthouse-ci]. S8-AT-04 [security/zap-baseline] in nightly. S8-AT-05 [security/headers.test]. S8-AT-06 [knip/depcheck].

## S9 · Mobile (Expo) core
Login/OTP, home, catalog, product, scan, stock check, quick sale, item picker, invoice share, receive payment, parties, notifications (the `M_*` screens). Offline-tolerant drafts, FlashList, WebP via expo-image, push notifications, biometric lock.
- **TC:** S9-TC-01 each M_ screen matches design at 390 px and 360 px. S9-TC-02 airplane mode: draft saved, syncs once online, no duplicate bill. S9-TC-03 RTL mirrored.
- **UAT:** S9-UAT-01 Salesman at a counter makes a bill in under 60 seconds with scan. S9-UAT-02 Owner checks today's sales from home.
- **Automated:** S9-AT-01 [mobile/maestro/*.yaml] login, scan, quick sale, payment. S9-AT-02 [mobile/jest] hooks and offline queue. S9-AT-03 [EAS build in CI].

## S10 · Purchase, agents, commission
Purchase orders, vendor bills, debit notes, CH purchase bill, split purchase, Pay Vendor oldest-first, agents with rules by customer/category/product, commission earned as paid, payouts, agent statement. Tests: commission never earned on deductions, credit notes reduce it, split-purchase pairing, cross-tenant coverage.

## S11 · GST returns, e-invoice, e-way
GSTR-1, GSTR-3B, HSN summary, e-invoice and e-way via provider API (timeout + retry + queue), CH excluded from all returns. Tests: golden-file returns from Odoo Dhagabook data for the same invoices (parity), provider failure handling.

## S12 · Reports and dashboard
Dashboard widgets, receivable ageing, stock summary, sales by design/colour, export PDF/XLSX with Books switch. Tests: reports reconcile to ledger, 100k-row export in background job.

## Later phases
Production/BOM/job work, HR/payroll, CRM/follow-ups, WhatsApp (Meta Cloud API), online store, AI assistant with streamed responses, licensing/plan limits, Odoo data import (separate sprint if wanted).

---

## Cross-cutting epics (created once in PMS)
- **Security testing:** cross-tenant auto suite, permission matrix, ZAP, semgrep, gitleaks, dependency scan, pen-test checklist before launch.
- **Performance:** checklist in the plan, with budgets enforced in CI.
- **CI/CD:** PR pipeline, nightly pipeline (ZAP, k6, Lighthouse), deploy to Hostinger with migrate + health check + rollback, EAS mobile builds.
- **Observability:** OTel, RUM, alerts.
- **UAT programme:** UAT scripts per sprint, sign-off stage per sprint, a final UAT with real shop owners.

## Parity check against Odoo Dhagabook
Before each sprint closes, run the same scenario on Odoo (`cc_community_dhagabook`, http://localhost:1213) and on Native and compare totals. Parity scenarios live next to the UAT cases.
