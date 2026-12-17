# Operations: deploy, migrations, backup and restore

## Deploying a change that has a migration
Migrations are NOT run by the Vercel build. Run them yourself, in this order:
1. Take a restore point first (see Backups below).
2. From a machine that has the owner database URL (never commit it): `npm run migrate` in `apps/api`. It applies every file in `apps/api/migrations` that is not yet recorded, in number order, each in its own transaction.
3. Deploy the API, then the web app. Write migrations so the OLD code keeps working against the NEW schema (add columns with defaults, never drop or rename in the same release), because the migration lands before the new code.
4. If the API role gets "permission denied" on a new table, the table needs a grant: copy the pattern in `114_app_user_grants.sql`.

## Backups
- The database is on Neon. Keep point-in-time restore switched on (Neon console, Project, Settings, Restore window). Use at least 7 days.
- Before any risky migration, create a Neon branch from the current state (Console, Branches, Create branch). It is instant and is the rollback.
- The app also has Settings, Import and backup, which downloads the business data as a file. Do this weekly and keep the file somewhere other than the server.

## Restoring
1. In the Neon console choose Restore, pick the time just before the problem, and restore into a NEW branch (do not overwrite).
2. Check the data on that branch (point a local API at it, open a few invoices, run the stock and ledger reports).
3. Switch the production database URL in the Vercel project settings to the restored branch, redeploy the API, and keep the old branch for a week.
4. Rehearse these four steps once before real customers use the app, and again after any big schema change.

## Shared settings that must exist in production
`DATABASE_URL` (app role), the owner URL used only for migrations, `RESEND_API_KEY` and `MAIL_FROM` (sign-up mail), and the WhatsApp variables. `GET /health` reports whether mail is configured.
