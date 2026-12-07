# Sprint 8 · Tests and QA guide (S8.6)

This sprint hardens what exists. Most of it is checked by automated tests; the manual cases are short.

## BC1 · Fast enough on a normal connection (S8-AT-01)
1. The k6 script `e2e/k6/mixed-load.js` simulates 100 users on one team reading lists and the ageing report. Run it against the test API: `k6 run -e BASE_URL=https://dhagabook-api.vercel.app -e TOKEN=… -e TEAM=… e2e/k6/mixed-load.js`. It fails if lists take more than 200 ms (95th percentile) or reports more than 400 ms, or more than 1% of requests fail.
2. On the test hosting (free tier, cold starts) the first request after a quiet period is slower; judge the run after a minute of warm-up. This gate is for the production server (Hostinger).

## BC2 · No N+1 queries (S8-AT-02, S8-TC-04)
1. Automated: `apps/api/src/hardening.int.test.ts` counts the database queries of each list and report. Each stays inside a small budget, and the count is identical with 1 row and with 25 more parties and invoices.

## BC3 · Security checks (S8-AT-05)
1. Open https://dhagabook-api.vercel.app/health and view the response headers: `x-content-type-options: nosniff`, `x-frame-options: DENY`, a `content-security-policy`, `strict-transport-security`, `cache-control: no-store`.
2. The web site sends a Content-Security-Policy that allows scripts and styles from itself only and data only to itself and the API.
3. Typing `'; DROP TABLE parties; --` into any search box finds nothing and breaks nothing.
4. A JSON request body larger than 1 MB is refused (413).
5. Sensitive actions leave an audit entry: **Audit** (API `GET /teams/{id}/audit`, owner/manager/accountant): cancelled invoices and payments, credit notes, the negative-stock switch, with who and why. Nobody can edit or delete entries.

## BC4 · Usable on a slow phone (S8-UAT-01)
1. Not run in this sprint. It needs a low-end Android on 3G; it is a manual release check (see Known gaps).

## Automated coverage
| Id | Where | CI job |
|---|---|---|
| S8-AT-01 | e2e/k6/mixed-load.js (thresholds fail the run) | manual / nightly later |
| S8-AT-02 | apps/api/src/hardening.int.test.ts "query budget" | integration |
| S8-AT-05 | same file, "security headers and CORS", SQL text, oversized body | integration |
| S8-AT-06 | knip (unused dependencies and files) | CI |
| Audit | same file, "audit trail" | integration |

## Also in this sprint
- Fixed: the browser could not send the `Idempotency-Key` header to the API (CORS), which would have broken saving invoices and payments on the live site. Now allowed, with a test.
- Every request runs with a 15-second database statement timeout; queries slower than 500 ms are logged.

## Known gaps (carried forward)
- S8-AT-03 Lighthouse CI with 4G + 4× CPU throttling, S8-AT-04 ZAP baseline, and the low-end Android check are not set up: they need a stable production build and a scan target (they belong to the Hostinger rehearsal).
- No Redis cache, PgBouncer or OpenTelemetry on the test hosting (Vercel + Neon already pools connections). Added when moving to Hostinger.
- Server-side PDF in a worker and virtualised long lists are not done: lists page 50 at a time with Load more.
