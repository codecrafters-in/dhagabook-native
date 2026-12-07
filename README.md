# Dhagabook Native

Standalone multi-tenant Dhagabook (no Odoo): Next.js web, NestJS API, PostgreSQL with row-level security per team, Expo mobile.

```
apps/api      NestJS + Fastify        npm run dev -w @dhagabook/api   (port 4000, GET /health)
apps/web      Next.js                 npm run dev -w @dhagabook/web   (port 3000)
apps/mobile   Expo Router             npm run dev -w @dhagabook/mobile
packages/shared   Zod schemas, pagination helpers
packages/ui       design tokens
infra/        one docker compose stack: postgres, pgbouncer, redis, otel, jaeger
docs/         sprints, test cases, UAT (also in the PMS project "Dhagabook Native")
```

Setup: `npm install && npm run infra:up`, copy `.env.example` to `.env`.
Checks: `npm run build`, `npm test`, `npm run typecheck`.
Note: React is pinned to 19.3.0 for every workspace (Expo requires it); do not bump it alone.

QA runner (Pass / Fail per case, shared by the team): https://claude.ai/artifact/A8aZcaHY5dc7Bdzz4N8k1m
Register: `npm run qa:register` rebuilds docs/qa/register.json (112 cases) from docs/sprints.md. Integration tests: `npm run test:int`. Browser tests: `npm run e2e`. Load smoke: `npm run k6`.

## Deploying the web app to Vercel (preview and testing)
Project root directory: `apps/web`, with "Include source files outside of the Root Directory" turned on (see `apps/web/vercel.json`).
The API (NestJS) and Postgres do not run on Vercel; point the web app at the API with `NEXT_PUBLIC_API_URL`.
