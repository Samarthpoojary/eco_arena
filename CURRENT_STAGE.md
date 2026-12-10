# ECO ARENA — Current Stage and Remaining Work

Updated: 2026-12-10

## Current status

Stage 16 (Round 2 township) has its core implementation and backend integration complete. Deployment readiness is prepared, but the app has not been deployed. Organizer decisions and production-host verification remain release blockers.

## Implemented changes by area

### Backend, authentication, and team state
- Node backend with SQLite persistence, HttpOnly sessions, CSRF validation, host/player role checks, Round 1 closed by default, and host-controlled opening.
- Round 2 township state is scoped to the authenticated team and persisted by the backend. Server validates state-changing actions; recipes, production, build costs, and starting resources remain inactive/unconfigured.
- Host can lock/unlock each team's map, enter activity/puzzle points, and inspect team-scoped state.
- Player map hides the History button intentionally; history remains in backend state.
- Generic township preview remains blurred for signed-out, locked, unavailable, and no-box access. A real team map should be exposed only after backend authentication, box award, and map unlock are confirmed.

### Crisis content
- The supplied `ECO_ARENA_Round_Two_Rules_Website_Brief.pdf` does not provide authoritative card-by-card names, choices, GC costs, and hidden scores.
- The unverified, previously untracked `eco_arena_crises.js` draft was removed from the workspace and is not shipped. Normal backend startup has no crisis catalog; host/player APIs return no cards and reject publish/edit/choice operations until approved data is supplied. Test-only fixtures are injected by backend integration tests and are not production defaults.
- No starting GC, crisis effects, or scoring rules are inferred. Card 20's “all five land types” wording remains a flagged organizer mismatch; no five-land-type map has been implemented.

### Frontend, performance, and deployment preparation
- Frontend build emits a static `dist/` site and accepts the API origin through `ECO_ARENA_API_BASE_URL`.
- Netlify configuration and a separate Node API setup are documented. Backend production startup requires `ECO_HOST_CODE`, exact `ECO_ALLOWED_ORIGINS`, and an absolute `ECO_DB_PATH` on durable storage.
- Traffic following/rendering improvements reduce known collision and rendering costs, but constant FPS has not been guaranteed or benchmarked across devices.

## Verification

- `npm test`: passed — handoff 18 assertions; traffic 18,601; Stage B 51; Stage C 25; Stage D 88; Stage E 13.
- `npm run build`: passed using local API origin `http://127.0.0.1:8793`.
- JavaScript syntax checks and `git diff --check`: passed.
- Stage D uses temporary SQLite data and verifies closed-by-default Round 1, auth/role boundaries, team isolation, state persistence after restart, inactive rules, and disabled production crisis actions. Crisis flow tests use explicit, test-only dependency injection.
- Public HTTPS, live provider TLS/cookies, separate-device behavior, durable provider disk/restart, backup/restore, and a full security audit remain unverified. The no-box frontend visual gate was not re-tested in a browser during this final review.

## Changes still needed

1. Obtain organizer-approved crisis-card source data specifying every card's exact name, choices, GC costs, and hidden scores; only then re-enable crisis configuration and publication.
2. Ask organizers to resolve Card 20's “all five land types” wording against the shared township map.
3. Confirm starting GC/inventory/resources, build costs, recipes, production amounts/timing, crisis effects, and scoring. Keep each inactive until confirmed.
4. Configure production secrets and origins securely: `ECO_HOST_CODE`, `ECO_ALLOWED_ORIGINS`, `ECO_DB_PATH`, `NODE_ENV=production`, `PORT` from the host, and Netlify `ECO_ARENA_API_BASE_URL` over HTTPS.
5. Before release, deploy to the selected providers and verify HTTPS, Secure/HttpOnly cookie behavior, CORS/CSRF, host and player flows, team isolation, persistent-disk restart, and backup/restore on public domains and separate devices.
6. Re-run browser checks for no-box/locked/signed-out/error blurred previews and awarded/unlocked unblurred access. Profile representative devices if a frame-rate target is required.
7. Perform a separate security review before production; current integration tests are not a full security audit.

## Change inventory

- Deployment: `package.json`, `netlify.toml`, `scripts/build-frontend.js`, `eco_arena_config.js`.
- Backend/auth/API and integration tests: `server.js`, `eco_arena_backend.js`, `stageB-auth.test.js`, `stageC-backend.test.js`, `stage6-backend.test.js`, `stageE-deployment.test.js`.
- Round 2/map/handoff/host controls: `eco_arena.html`, `eco_arena_host.html`, `eco_arena_auction.html`, `eco_arena_auction_host.html`, `round2-handoff.js`, `round2-handoff.test.js`, `eco_arena_engine.js`.
- Traffic/performance: `eco_arena_traffic.js`, `eco_arena_traffic.test.js`.
- Documentation/ignore rules: `.gitignore`, `PROGRESS.md`, `STAGE_16_ROUND2_TOWNSHIP.md`, this file. The removed untracked `eco_arena_crises.js` draft is not part of the pushed file set.

No SQLite databases, WAL/SHM files, temporary test data, credentials, or secrets belong in Git.
