# ECO ARENA — Current Stage and Remaining Work

## Current status

The Supabase/Postgres and Vercel migration is implemented locally. The user has applied `supabase/schema.sql` and verified its RLS/publication setup. Async database access, the shared Round 1/Round 2/Host routes, Supabase Realtime, and the Vercel `hnd1` catch-all function are in place.

The automated suite passes against an embedded PostgreSQL test database. No live Supabase credentials were used for integration testing, no SQLite records have been transferred, and nothing has been deployed to Vercel.

## Implemented

- Replaced the backend's `node:sqlite` calls with the `postgres` package using `DATABASE_URL`, TLS, `prepare: false`, and one connection per serverless instance.
- Converted database access and route transactions to `async`/`await`. Box awards, code replacement, handoff, market actions, and crisis actions use transactions and conditional writes/row locks for concurrency safety.
- Kept the existing API paths, cookie names, CSRF behavior, and response shapes, except the previously approved Postgres/source labels and the explicitly requested `/api/events` replacement.
- `/api/events` returns a one-time JSON snapshot. The snapshot contains only Round 1 availability, the current box, box status/base price, and awarded team names; it does not contain codes, session tokens, CSRF tokens, or team IDs.
- Replaced browser SSE with Supabase Realtime updates on `public.public_state`. The frontend receives the Supabase URL and publishable key at build time.
- Added the Vercel catch-all API function and configured the `hnd1` region and `dist` output.
- Added an opt-in, read-only-source migration script. It does not copy data unless invoked with `--confirm-private-data-transfer`; incomplete or unhashed session records are rejected, and the target must contain only schema-seeded data to prevent overwriting existing records.
- `.gitignore` excludes `.env`, `*.db`, SQLite WAL/SHM files, `node_modules`, and `dist/`.
- No UI styles or visual structure were changed for this migration.

## Verification

- `npm test`: passed — Postgres adapter, handoff, traffic, Stage B, Stage C, Stage D, and Realtime client tests.
- `npm run build`: passed. A Vercel-mode build confirmed `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` are injected into the generated frontend configuration.
- `node --check` passed for the backend, API handler, frontend client, build script, migration script, and test harness.
- The route integration tests use PGlite with the project schema; no SQLite test database is used.
- Live Supabase API connectivity, live Realtime delivery, Vercel deployment, public HTTPS/cookies, and browser end-to-end behavior remain unverified.

## Remaining work before release

1. Add the environment variables below to Vercel and deploy.
2. Verify a live API request, Supabase Realtime update, host/player sign-in, CSRF, Round 1 award/open, and the Round 2 handoff in a browser.
3. Keep the migration script unused unless the owner explicitly decides to transfer existing SQLite records.
4. Confirm organizer-approved recipes, resources, starting assets, production rules, crisis effects, and scoring before enabling any currently inactive game rules.

## Vercel environment variables

- `DATABASE_URL` — Supabase Postgres connection string using the transaction pooler on port `6543`.
- `SUPABASE_URL` — Supabase project URL.
- `SUPABASE_PUBLISHABLE_KEY` — Supabase publishable key; this is intentionally exposed in the frontend build.
- `ECO_HOST_CODE` — private host passcode.
- `ECO_ALLOWED_ORIGINS` — exact allowed browser origins, comma-separated if needed.
- `ECO_ARENA_API_BASE_URL` — leave empty for same-origin Vercel hosting; set only when the API is on a separate origin.

`NODE_ENV` is supplied by Vercel. Do not put `DATABASE_URL` or `ECO_HOST_CODE` in browser configuration.

## Relevant files

- Backend and Vercel: `server.js`, `api/_lib/db.js`, `api/[...path].js`, `vercel.json`
- Supabase and build: `supabase/schema.sql`, `scripts/build-frontend.js`, `scripts/migrate-sqlite-to-supabase.js`, `.env.example`
- Realtime client: `eco_arena_backend.js`
- Tests: `api-db.test.js`, `test-utils/async-postgres-db.js`, `stageB-auth.test.js`, `stageC-backend.test.js`, `stage6-backend.test.js`, `stageE-deployment.test.js`

No database, WAL/SHM file, credentials, or private records belong in Git.
