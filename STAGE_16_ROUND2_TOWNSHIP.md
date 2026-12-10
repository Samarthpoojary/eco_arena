# Stage 16 — Round 2 township (team-only map)

Date: 2026-12-07
Status: IN PROGRESS (Stages A–D complete; deployment readiness prepared; live release blocked)

Rules for this build: one stage at a time; Round 1 is integrated only as needed for authenticated access; backend authentication and persistence are implemented; unconfirmed recipes, rates, prices, starting resources, crisis effects, and scoring stay inactive or provisional.

## 16.1 — Data and handoff (prompt "Stage 1")
Status: COMPLETE

### Objective
Organize the mystery-box data Round 2 needs and define the interface that passes the signed-in team and its awarded box from Round 1 to Round 2, in a way a backend can replace.

### Work completed
- Created `round2-handoff.js` (new file, no existing file edited). It turns a Round 1 award into an 8-item Round 2 box (five house tiers with display-only population ranges, land, factory, resource) and reports session status `ready / no-team / no-box / locked / error`.
- Local prototype provider reads `ecoArena.round1.auction.state.v2` through `ECOArenaRound1` and keeps the signed-in team id in `sessionStorage` (`ecoArena.round2.session.v1`). Labelled prototype fallback; not secure, not cross-device.
- `setProvider()` accepts a backend provider (`getCurrentTeam`, `getAwardedBox`, `getSavedState`, optional `saveState`, `subscribe`); a provider missing a required method is rejected.
- Empty, editable `RECIPES` config: no recipe is invented. `getRecipe()` returns null for every factory today.
- `compareWithGuide()` lists differences between the Round 1 catalog and rows taken from the organizer's guide, without changing anything.

### Files
- New: `round2-handoff.js`, `round2-handoff.test.js`.
- Updated: `PROGRESS.md`, `SOURCE_OF_TRUTH.md` (section 3b and link), this note.
- Not touched: `eco_arena.html`, `eco_arena_host.html`, `eco_arena_auction.html`, `eco_arena_auction_host.html`, `eco_arena_round1.js`, `eco_arena_old.html`.

### Decisions and defaults
- Authority for box contents: the 20-box table already in `SOURCE_OF_TRUTH.md` and `eco_arena_round1.js`, because the guide file was not provided. Conflicts are recorded in `SOURCE_OF_TRUTH.md` section 3b rather than resolved.
- "Unlocked" means the box has been opened in Round 1 (to be confirmed).
- No Round 2 saved state exists yet; `getSavedState()` returns null in the fallback.

### Checks performed
- From the project folder, `node --check .\round2-handoff.js` — exited 0 with no output.
- From the project folder, `node .\round2-handoff.test.js` (run against the real `eco_arena_round1.js` with stubbed browser storage) — exited 0 and printed `PASS 15 assertions`.
- Confirmed `round2-handoff.js`, `round2-handoff.test.js`, and this stage note are present in the project folder.
- Inspected both auction pages: `eco_arena_auction.html` (21,990 bytes) is the current player page and contains team sign-in and the “Open your box” action; `eco_arena_auction_1.html` is absent.
- Not performed: any browser check, any visual review, or wiring into a page.

### Open items for the next stage

- The current Round 1 player-page filename is confirmed as `eco_arena_auction.html`; the intended meaning of "unlocked" still needs organizer confirmation.
- Provide the mystery-box guide so `compareWithGuide()` can verify the table.

## 16.2 — Team-specific Round 2 access (prompt "Stage 2")
Status: COMPLETE (browser flow checked; limitations below)

### Objective
Open Round 2 only for the signed-in team whose awarded box has been opened, show only that team's city, and use that box for its build options.

### Work completed
- Installed the downloaded Stage 2 player page and map. The player page sets the local team on sign-in, clears it on sign-out/forced sign-out, and shows the handoff states. Once the box is open, it offers **Round 2: Open Township**.
- The map gates access unless the handoff state is `ready`. In the ready state it shows only the signed-in team's city; it removes the all-team selector and derives build options from the awarded box.
- The old team-number factory/source assignments were removed from the downloaded map. Factories remain inactive because no recipes are confirmed; no backend or new recipe was added.
- Reworked the player team picker as a search field with a visible, scrollable list of team buttons, immediate case-insensitive partial matching, selected-team feedback, a clear-search button, and a no-results message. The team-code matching/sign-in validation remains in place. The list is only part of sign-in; it is hidden after login.

### Files changed/installed
- `eco_arena_auction.html` — installed from `files\` and updated for the visible team-search list.
- `eco_arena.html` — installed byte-for-byte from `files\`; no further map edits.
- `round2-handoff.js` — installed from `files\`; its SHA-256 matches the existing Stage 1 file.
- `STAGE_16_ROUND2_TOWNSHIP.md` and `PROGRESS.md` — merged with downloaded Stage 2 notes while preserving existing Stage 1 and project history.
- Not changed: `eco_arena_round1.js`, `eco_arena_host.html`, `eco_arena_auction_host.html`, and `eco_arena_old.html`.

### Checks performed
- All five requested files were present in the project `files\` folder. Before merging documentation, the downloaded progress and stage notes were checked against the existing root versions; existing history and the Stage 1 in-folder checks were retained.
- `node --check .\round2-handoff.js` — exited 0. `node .\round2-handoff.test.js` — exited 0, `PASS 15 assertions`.
- Node `vm.Script` parsed the inline scripts in `eco_arena_auction.html` and `eco_arena.html`. Both pages returned HTTP 200 from `python -m http.server 8792 --bind 127.0.0.1`.
- Browser at `http://127.0.0.1:8792`: all three test teams appeared initially. `ECO` returned Team EcoKids, Eco Brain, and ECO Monopoly; `kids` returned only Team EcoKids; a no-match query showed the empty-results message; Clear restored all teams. Selecting Team EcoKids and entering its matching host-issued code signed in successfully.
- Through the host/player flow, Box 01 was shown and awarded to Team EcoKids, the player opened it, and the Round 2 link displayed the Team EcoKids map without an all-team selector. This checked the team list stays in sign-in and does not become an in-game team switcher.
- Desktop screenshot review showed the search field and results list together. At 390×844, measured search and result widths were 303 px inside the 343 px panel; content continues vertically without horizontal overflow.
- Test-created `ecoArena.round1.auction.state.v2` and `ecoArena.round2.session.v1` values were cleared. The temporary server on port 8792 was stopped and verified absent.

### Remaining limitations
- This remains a same-browser/localStorage prototype, not a backend or cross-device sign-in.
- No general visual review of all map states, alternate desktop window size, host-console one-team view, or building placement from the opened team flow was performed in this task.
- Organizer confirmation is still needed for the meaning of "unlocked" and the resource classifications. The mystery-box guide was not available.

## Stage 3 — production and market UI
Status: COMPLETE (production stays inactive; market uses backend actions)

What was done:
- Updated `eco_arena_round1.js` with 30-box catalog (Boxes 21–30 provisional defaults; Box 3 corrected to Feed Mill + Fruits per organizer guide; Box 21 noted as duplicate, conflict recorded without changing Box 21).
- Stage C removed the draft factory-input mapping and `⚠ Missing` claims. No recipe or resource requirement is inferred without organizer confirmation.
- `eco_arena.html` uses backend-validated market list/buy/cancel actions and displays server-provided offers. Production remains inactive in the UI and backend until rules are confirmed.
- Updated `SOURCE_OF_TRUTH.md` section 71: Box 3/21 duplicate recorded.
- Updated `PROGRESS.md`: Stage 3 complete.
- UI explains: factory recipe unconfirmed → factory stays inactive; resource type unconfirmed → inputs needed through marketplace; production quantities, rates, and timing not confirmed per organizer.

What remains blocked until organizer confirmation:
- Actual production recipes, inputs, outputs, quantities, and rates (guide gives names only).
- Starting GC and inventory; new townships intentionally begin empty.
- Crisis effects and scoring.
- Crisis logic, population work, city-animation work.

### Next stage
Stage 5 — living-city animations and polish. Crises are backend work and must not be assigned to Stage 5.

## Stage 4 — Population display and market reference cleanup (complete)
Status: COMPLETE

### Objective
Implement estimated population range display for the signed-in team's built houses, remove stale Stage 3 market references, and finalize frontend Stage 4 changes.

### Work completed
- Fixed `eco_arena_round1.js` `estimatedPopulation()` function: uses building kind codes (h0–h4) directly against hardcoded ranges `{h0: [2,5], h1: [5,15], h2: [15,40], h3: [50,150], h4: [150,300]}`; returns `minPop–maxPop` or `0–0` if none built; labeled "display only".
- Updated `eco_arena.html` build mode panel to display `${estimatedPopulation(t)}` (display only, does not affect production or scoring) with UI note: "Factory recipe unconfirmed: factory stays inactive until confirmed by backend. Resource type unconfirmed: inputs needed through marketplace."
- Removed stale Stage 3 market references: Market mode now shows "No inventory yet. The shared marketplace will be available after backend connection." (prototype honest state, requires backend).
- Verified Node syntax checks pass for all edited files.

### Files changed
- `eco_arena_round1.js`: Fixed `estimatedPopulation()` function implementation.
- `eco_arena.html`: Updated build mode UI to display population range and updated market panel messages.
- `PROGRESS.md`: Marked Stage 4 complete.

### Checks performed
- `node --check .\eco_arena_round1.js` — exits 0 with no output.
- `node --check .\round2-handoff.js` — exits 0 with no output.
- Node `vm.Script` parsed inline scripts in `eco_arena.html` and `eco_arena_auction.html`; both pages returned HTTP 200 from `python -m http.server 8792 --bind 127.0.0.1`.

### Open items for the next stage
- Stage 5 — living-city animations and polish. Crises are backend work and must not be assigned to Stage 5.
- Stage 6 — backend integration handoff/documentation.

## Stage 5 — Living-city animations and polish
Status: COMPLETE (Stages 1–5 done)

### Objective
Add living-city animations, visual polish, and diegetic UI enhancements to the Round 2 township map.

### Completed work
- Added subtle background animations (cars via CAR array, birds via BIRD array, smoke via SMOKE array) for city life.
- Improved hover previews and plot selection feedback with animated building placement previews.
- Added visual distinction for built vs. unbuilt plots via card styling (ready/req classes).
- Polished HUD elements, tooltips, and action notifications with estimated population display.
- Added responsive behavior adjustments for mobile and desktop window sizes via zoom controls.

### Blocked by
- No backend requirements for this stage; purely frontend/cosmetic work.
- City-animation work should not implement crisis logic or population scoring.

### Next stage
Stage 6 — Backend integration handoff/documentation.

## Stage 6 — Backend integration and cross-device synchronization
Status: IN PROGRESS (Stages A–D complete; deployment readiness prepared; live release blocked)

### Stage A — Workspace reconciliation & rule cleanup (complete)
- Backed up pre-Stage-A local changes to scratch (`local_changes.patch` + file copies).
- Aligned `eco_arena.html`, `round2-handoff.test.js`, `eco_arena_auction.html`, and `eco_arena_auction_host.html` with `origin/main` (`c7553bd`: blurred preview gate, no player Reset/Ranks, `prototype-local` rejection, Round 1 fail-closed gate) while preserving Round 1 UI fixes (player single-border combobox, amber Physical bidding alert, host `On display` overlap fix, redesigned team roster, and sale combobox/modal).
- Disabled invented factory recipes (`RECIPES = {}`), invented crisis penalties/drains (`CRISES = {}`), and invented scoring formulas in `eco_arena_engine.js`.

### Stage B — Authoritative Round 1 gate, HttpOnly hashed-token auth, CSRF & role checks (complete)
- Added `round1_open` (default `0`, fail-closed) to `round1_meta` in `server.js` with `POST /api/round1/availability` (host-only) and enforcement on `POST /api/round1/signin`.
- Switched sessions to `HttpOnly` `eco_session` cookies with SHA-256 hashed tokens in SQLite `sessions`, removing raw token JSON responses and `sessionStorage` token storage from `eco_arena_backend.js`.
- Added `eco_csrf` + `X-CSRF-Token` (`timingSafeEqual`) and same-origin `Origin` checks on all state-changing API routes, plus strict `host` vs `player` role enforcement and `code` redaction on non-host `GET /api/round1/state`.
- Wired Round 1 availability gate and host passcode sign-in UI in `eco_arena_auction.html`, `eco_arena_auction_host.html`, and `eco_arena_host.html`.
- Verified with `stageB-auth.test.js` (41 HTTP integration assertions), `round2-handoff.test.js` (17 assertions), and Node syntax/inline-script checks.
- Stage C completed authenticated Round 2 persistence. The Stage D test-contract refresh and remaining rule/deployment work are tracked below.

### Stage C — Authenticated Round 2 map state (complete)
- `eco_arena.html` loads `eco_arena_backend.js` after `round2-handoff.js` and before requesting a session. The provider reads the HttpOnly-cookie-authenticated `/api/round2/session`; the map accepts state only when the authenticated team, awarded/unlocked box, and saved-state team/box IDs agree. It also loads `eco_arena_engine.js` for the existing display-only population range shown in the Build panel.
- The map hydrates one team from backend `saved` fields (`buildings`, `inventory`, `gc`, `history`) and replaces its state only with server responses. Build and marketplace actions use existing per-action APIs with server-side authorization and validation; there is no generic client-supplied township-state save. Market listings are public offers, not access to another team's private township state.
- Gated/loading, signed-out, locked, and connection-error states retain the blurred generic preview. Revalidation clears in-memory private state and the host bridge snapshot before checking access; the map also revalidates on tab visibility, authentication/auction events (including while gated), relevant team events, and event-stream reconnects.
- New townships and host resets start empty (`GC: 0`, empty inventory/buildings) rather than receiving invented starter resources or buildings. The player session no longer returns the global leaderboard. Production is inactive in the map and its API returns HTTP 409 until organizers confirm recipes, amounts, and timing. Recipe data remains empty; scoring remains inactive/display-only.
- Verification: `stageC-backend.test.js` passed 21 HTTP assertions on a temporary SQLite DB, including sign-in, locked/opened boxes, empty initialization, server-validated build and market persistence, forged client-state/team IDs, cross-team access denial, leaderboard omission, and state/history persistence after server restart. `stageB-auth.test.js` passed 41 assertions; `round2-handoff.test.js` passed 17 assertions. Browser checks against a separate temporary backend verified Alpha-to-Beta session switching (old map cleared while Beta was locked, then Beta's map automatically loaded after box opening), the Build panel and display-only population range, and inactive production. Signed-out, locked, and simulated connection-error states retained a `blur(2px)` canvas and no team HUD; retry returned to the signed-out state. JavaScript syntax and inline-script parsing passed.
- Remaining: organizer-confirmed starting resources are absent, so new teams have no GC or inventory. Build costs are now unconfigured and build actions stay disabled until organizers approve them. Recipe, production, crisis, and scoring rules remain inactive. Deployment preparation is recorded below; a live HTTPS deployment and durable-disk verification remain blocked.

### Stage D — Current-contract backend integration test (complete for this task)
- Replaced the obsolete `X-Eco-Session` test flow in `stage6-backend.test.js` with an HTTP client that retains server-issued cookies, sends the HttpOnly `eco_session` cookie and matching `X-CSRF-Token`, checks CSRF and same-origin rejection, and never expects raw session tokens in JSON.
- The test covers closed-by-default Round 1, host open/close, host/player route boundaries, distinct player sessions, locked/opened boxes, team-only Round 2 reads and resets, empty initial resources, and state fields after a server restart. A test-only SQLite fixture seeds synthetic values solely to exercise persistence; no gameplay API or game rule is added.
- Inactive-rule checks assert empty `RECIPES`/`CRISES`, HTTP 409 for production with no state change, an empty host crisis catalog, and HTTP 400/no township effect for an unknown crisis.
- `node stage6-backend.test.js` passed 57 assertions using a temporary SQLite database; its temporary DB directory is removed in `finally`. The test also checks the health endpoint and Round 1 SSE notification.
- Regression run: `node stageB-auth.test.js` passed 41 assertions; `node stageC-backend.test.js` passed 21 assertions; `node round2-handoff.test.js` passed 17 assertions. JavaScript syntax checks passed.
- Same-browser browser flow against a separate temporary backend: host signed in, opened Round 1, created a team and code, recorded a Box 01 award, and player signed in, opened the box, then loaded only that team's unblurred Round 2 map (GC 0). Temporary DB/server were cleaned up.
- Historical browser limitation (resolved during deployment readiness below): the host page showed a stale local-storage/prototype footer while connected to the backend. The footer was removed, and the map's stale “sample boxes are not final” banner was replaced with an explicit inactive-rules notice. Browser coverage still uses loopback HTTP; public TLS, real-provider cookies, and separate-device behavior remain unverified.

### Remaining gameplay-rule and live-deployment blockers
- Activate production only after organizers confirm recipes, outputs, rates, and timing.
- Implement crisis effects and scoring only after organizers confirm those rules.
- No live deployment was performed. Verify HTTPS, production cookies, custom-domain CORS, provider disk durability, and backup/restore before release.

## Integration follow-up (2026-12-09; pre-Stage-B baseline at c7553bd)

### Changes made
- The player-facing Round 2 map no longer renders a Reset menu/button or Reset confirmation panel. The separate host-only Reset command remains in `eco_arena_host.html` and its bridge handler.
- Map bootstrap now starts in a gated loading state, distinguishes signed-out, missing-box, unopened-box, and provider/connection-error states, and offers a retry after connection errors. It rejects the default `prototype-local` source because it is not authenticated. A backend `ready` handoff initializes one map team from the returned team and awarded, unlocked box; it does not expose a team switcher.
- The shared township background now renders in every gated state from a generic, empty preview model, never from a saved or session team. The canvas is lightly blurred beneath the status card; HUD, map actions, zoom controls, and build placement remain unavailable until the authenticated `ready` handoff. The authenticated map is unblurred only after validation.
- Browser verification exposed and fixed a renderer error: the ambient car animation referenced lane 3 while only two lanes were defined. The already-configured third outer loop is now included in the road lanes.
- At this frontend-only checkpoint, Round 1 player sign-in failed closed with the clear message **“Round 1 is not open yet.”** The host and player pages disclosed that backend availability control was unavailable; no non-authoritative host toggle was added. Stage B below supersedes this blocker with a backend-controlled gate.
- Repository-wide search of the active player UI found no rank/ranking display. `eco_arena_old.html` is an untracked historical copy and is not the active player page; its prototype Reset remains outside the active UI.

### Pre-Stage-B diagnosis and backend contract
- This project contains only static HTML/JavaScript and Markdown; there is no backend source, API client/request, backend provider bootstrap, or Round 1 availability setting. The active map loads `eco_arena_round1.js` then `round2-handoff.js` and immediately calls `ECOArenaRound2Handoff.getSession()` from its inline script. No backend provider calls `setProvider()` before that request. The handoff therefore uses its default `prototype-local` provider: it reads the Round 1 `localStorage` adapter and a team id from `sessionStorage`. That is not authenticated, durable, or cross-device.
- The existing Round 2 provider interface is already documented and was not changed: call `setProvider()` before the map's inline bootstrap; provide `getCurrentTeam()` returning `{id, name}` or `null` for signed-out/invalid/expired sessions, `getAwardedBox()` returning `{boxId, land, houseTiers, factory, resource, unlocked}` or `null`, and `getSavedState()`. The box must use `unlocked: true` only after the backend confirms it is opened. Reject failed network/service requests so `getSession()` can report `error`. The backend developer must map the real auth/session service to these existing methods and load its provider after the handoff script and before the map bootstrap. This repository does not establish a provider script path, route, or other response fields; none are proposed here.
- Round 1 currently signs players in by comparing a team code against browser-local `ECOArenaRound1` state. There is no host open/close control or server-side authorization. To support host-controlled availability, the backend must persist Round 1 as closed when no explicit host-open action has occurred; authorize only the host to change that state; expose the authoritative current availability to player and host pages; reject player sign-in and every protected Round 1 action server-side while closed; and make changes apply across sessions/devices. The exact routes, payload field names, and auth mechanism must come from the backend developer's existing service contract. Frontend hiding/disabling alone is not enforcement.
- At this checkpoint, the player page was disabled and the host page stated that availability control was unavailable. This prevented the local UI from implying that Round 1 was open or that a browser-only toggle would secure it. Stage B below implements the backend gate and host control.

### Verification
- `node --check` passed for `round2-handoff.js`, `eco_arena_round1.js`, and `round2-handoff.test.js`; `node round2-handoff.test.js` passed with 17 assertions, including invalid/expired session and rejected-provider connection error.
- Node parsed inline scripts from `eco_arena.html`, `eco_arena_auction.html`, and `eco_arena_auction_host.html`; an HTTP smoke check returned 200 for all three pages and both adapter scripts.
- Browser test with a mock handoff covered provider missing (real local fallback), checking/loading (pending session), signed-out, missing box, locked box, and valid unlocked team. All denied/loading states had a visible blurred map, correct status card, no action controls, and no test private team name. The valid state was unblurred and showed only the authorized test team. No page errors occurred after the lane fix.
- Static source checks confirmed map `ready` derives the only team from the handoff, player-facing Reset/rank controls are absent from the active map UI, and host-only map Reset remains.
- Backend-issued valid/expired sessions, Round 1 open/closed state, API responses, and actual backend network failures were not exercised in this frontend-only checkpoint; the browser test's backend states were mocked. Stage B tests and limitations are documented above.

## Deployment readiness (2026-12-09; prepared, not deployed)

### Changes
- Added `package.json` with Node `>=24.18.0 <25`, `npm start`, `npm run build`, and the handoff/Stage B–E test commands. Added `netlify.toml` to publish only `dist/` and set Netlify's build Node version to `24.18.0`.
- Added `scripts/build-frontend.js`, which creates a static artifact containing only the active HTML/JavaScript frontend files and a generated public `eco_arena_config.js`. The frontend API origin comes from `ECO_ARENA_API_BASE_URL`; Netlify builds require an absolute HTTPS origin and fail if it is missing. Local development may leave it empty for same-origin use or set a loopback API origin.
- Updated `eco_arena_backend.js` to send credentialed cross-origin requests and credentialed event streams, obtaining the CSRF token from the authenticated session endpoint before Round 2 requests.
- Updated `server.js` with exact-origin credentialed CORS/preflight handling, production `Secure` session/CSRF cookies, production startup checks for `ECO_HOST_CODE`, `ECO_ALLOWED_ORIGINS`, and an absolute `ECO_DB_PATH`, and production API-only mode. The server binds to `0.0.0.0` and uses the platform-provided `PORT`. Production checks cannot prove that the configured DB path is actually mounted on durable storage.
- Removed unconfirmed engine build costs; client build controls are disabled and the server rejects builds until costs are configured. Starting resources remain zero/empty; production, recipes, crisis effects, and scoring remain inactive. Removed stale host local-storage/prototype footer copy and replaced the map's outdated sample-box banner with a clear inactive-rules notice.
- Added deployment-client and CORS/startup regression assertions in `stageE-deployment.test.js`, `stageB-auth.test.js`, `stageC-backend.test.js`, and `stage6-backend.test.js`.

Files changed (18):
- Runtime/deployment: `.gitignore`, `package.json`, `netlify.toml`, `eco_arena_config.js`, `scripts/build-frontend.js`
- Backend/rules/UI: `server.js`, `eco_arena_backend.js`, `eco_arena_engine.js`, `eco_arena.html`, `eco_arena_auction.html`, `eco_arena_auction_host.html`, `eco_arena_host.html`
- Tests: `stageB-auth.test.js`, `stageC-backend.test.js`, `stage6-backend.test.js`, `stageE-deployment.test.js`
- Documentation: `PROGRESS.md`, `STAGE_16_ROUND2_TOWNSHIP.md`

### Recommended hosting layout
- Publish only `dist/` as a Netlify static site.
- Run `node server.js` (or `npm start`) as a separate Render Node web service. Node includes the built-in `node:sqlite` module (added in Node 22.5); Node 24.18 runs the backend and tests here. `node:sqlite` is still experimental in the Node 24 line; no native SQLite package is required.
- Attach a paid Render persistent disk mounted at `/var/data`, set `ECO_DB_PATH=/var/data/eco_arena.db`, and run a single service instance. Render's default filesystem is ephemeral; only paths under the disk mount survive restarts/deploys. Disk-backed services cannot scale to multiple instances and deployments incur a brief service interruption. Use tested database backup/restore procedures; no live backup/restore was verified.
- Use same-site custom domains such as `https://arena.example.com` and `https://api.example.com`. Render can issue/renew TLS certificates and redirect custom-domain HTTP to HTTPS. The API cookie uses `SameSite=Lax`; same-site subdomains avoid relying on cross-site third-party cookies. Netlify's default `netlify.app` origin and Render's `onrender.com` origin are different sites and may have cookies blocked by browsers.

### Required environment configuration
Backend service:
- `NODE_ENV=production`
- `ECO_HOST_CODE` — required host passcode; set only in the backend provider's secret store, never in Netlify or browser config.
- `ECO_ALLOWED_ORIGINS=https://arena.example.com` — exact frontend origin(s), comma-separated only if additional origins are approved.
- `ECO_DB_PATH=/var/data/eco_arena.db` — absolute path inside the configured persistent disk mount.
- `PORT` — supplied by Render; do not hard-code a production port.

Netlify build:
- `NODE_VERSION=24.18.0` (also set in `netlify.toml`).
- `ECO_ARENA_API_BASE_URL=https://api.example.com` — public API origin, not a credential or secret; the production build rejects a missing, non-HTTPS, or non-origin value.

The browser receives only the API base URL. Session tokens remain in HttpOnly cookies; the CSRF value is used as a request header and host secrets remain server-side. CORS allows only configured origins with credentials, not `*`. Round 1 remains closed by default.

### Verification and limitations
- `npm test` passed: handoff 17 assertions; Stage B 49 HTTP assertions; Stage C 22 assertions; Stage D 60 integration assertions; Stage E 9 deployment-client assertions. Tests use temporary SQLite databases and clean their test data.
- `NETLIFY=true ECO_ARENA_API_BASE_URL=https://api.example.test npm run build` passed and emitted a static artifact with the configured HTTPS origin. A Netlify-mode build without `ECO_ARENA_API_BASE_URL` failed as expected before producing an artifact.
- Loopback split-origin browser check used static frontend `http://127.0.0.1:18841`, API `http://127.0.0.1:18840`, a temporary SQLite DB outside the repository, and a test-only host code. Host sign-in showed Round 1 closed initially; host opened it, created a team/code, awarded Box 01, and the player signed in, opened the box, and loaded that team's unblurred map (canvas filter `none`, GC 0). After restarting the backend with the same DB, the player's opened-box award still loaded and the map was unblurred. This verified local cross-origin credentials/CORS and application data persistence, not public HTTPS or disk durability on Render.
- In the same browser run, signed-out and backend-unavailable states displayed the generic map with `blur(2px)` and no team name/private HUD. Locked-state and cross-team read/write checks are also covered by the Stage C/D browser/integration tests; the live-browser setup did not use a second device.
- Browser UI checks found no local-prototype/local-storage warning in backend-connected Round 1/map views; the host's stale footer was removed and the map now lists inactive rules explicitly.
- No actual Netlify/Render service, custom domain, public TLS, Secure cookie, production environment secret, separate-device session, live persistent disk, or recovery-from-backup was exercised. The Netlify build used the documentation-only `api.example.test` origin. This is not a full security audit.
- No SQLite DB, WAL, SHM, credentials, or test data were added to Git. No commit or push was made; the recovery stash was preserved.

## Round 2 host controls and traffic follow-up (2026-12-09)

### Changes
- Added host-only, per-team Round 2 map lock/unlock controls. The backend verifies host role and the requested team; locked maps do not expose private state. A host unlock can expose an empty map for a team with no awarded box, but it does not add a box, starting resources, buildings, or build options.
- Added host-side crisis administration and manual choice support. The unverified preset content used during the initial implementation was later removed and crisis actions were disabled; no crisis card is currently available to publish. The exact card data must be confirmed by organizers first.
- Added manual activity/puzzle point entry as an append-only audit ledger with team totals. These points remain separate from GC and crisis scores.
- Removed the player map History button while retaining backend `history` state. Fixed the Round 2 handoff to carry authenticated session points, crisis choices, and market data through to the map; before this fix, the map rejected otherwise-valid backend sessions when these required fields were omitted by the handoff.
- Improved circular-road following distance, avoided redundant car rendering, capped device-pixel ratio at 2, and pause animation while the page is hidden. These reduce identified collision/rendering costs; constant frame rate is not guaranteed.
- Corrected the host summary label and hint to describe unlocked maps and the available host controls.

### Verification
- Earlier manual browser check against a temporary SQLite backend on loopback HTTP verified host sign-in, team setup, Round 1 opening, a Box 01 award, per-team map access, and manual points. Crisis publication in that earlier run used unverified preset content and is not representative of the current disabled-crisis behavior.
- Alpha signed in through the Round 1 UI, opened its awarded box, and loaded its host-unlocked Round 2 map. The map was unblurred, showed the team and its points, and had no History button. The host overview showed the matching point ledger.
- Beta signed in and loaded only its host-unlocked empty map: it showed no box, GC 0, points 0, and no build options. It did not show Alpha's name, award, or point entry.
- Locked and signed-out states showed the generic preview with canvas `blur(2px)` and no private team HUD. Aborting the session API request while keeping the page server available produced the connection-error preview with the same blur. The awarded Alpha map showed canvas filter `none` after access was confirmed.
- Before the crisis-content correction, `npm test` passed: handoff 18 assertions; traffic 18,601 assertions; Stage B 51 HTTP assertions; Stage C 25 backend assertions; Stage D 86 integration assertions; Stage E 13 deployment assertions. The current retest results after disabling unverified crisis content are recorded below.
- All browser records used a temporary test DB and test-only team/host codes; the backend was stopped and the temporary test directory was removed after verification. Existing workspace SQLite files remain ignored and untouched. No DB, WAL, SHM, credentials, or test data were added to Git.

### Remaining limitations
- Browser verification was local loopback HTTP, not public HTTPS or a separate device. It did not profile FPS across devices or certify a constant frame rate. The traffic tests validate lane spacing but are not a device performance benchmark.
- Crisis content and actions stay disabled until organizers approve exact card names, choices, GC costs, and hidden scores. The supplied rules brief does not contain those details.
- Card 20's “all five land types” wording remains a flagged organizer mismatch; no five-land-type map was introduced. No initial resources, build costs, recipes, production, crisis effects, or scoring rules were invented.
- This work is not a full security audit. Production TLS, public cookie behavior, live persistent-disk durability, and cross-device behavior remain unverified. At this original follow-up checkpoint, no deploy, commit, or push had been performed.

### Official platform/runtime references
- [Node.js `node:sqlite` documentation](https://nodejs.org/api/sqlite.html)
- [Render Node.js version selection](https://render.com/docs/node-version)
- [Render web services](https://render.com/docs/web-services)
- [Render persistent disks and limitations](https://render.com/docs/disks)
- [Render custom domains and TLS](https://render.com/docs/custom-domains)
- [Netlify build environment variables](https://docs.netlify.com/build/configure-builds/environment-variables/)

## Final status review (2026-12-10)

- Runtime crisis presets were removed. Normal server startup initializes no crisis definitions; host/player APIs expose an empty crisis catalog and reject crisis actions until approved data is supplied. The UI explains why crisis controls are unavailable. Stage D retains lifecycle coverage only through explicitly injected test fixtures, and verifies that a normal configuration hides and rejects them.
- `npm test` passed: handoff 18 assertions; traffic 18,601; Stage B 51; Stage C 25; Stage D 88; Stage E 13. `npm run build` passed with local API origin `http://127.0.0.1:8793`; JavaScript syntax checks and `git diff --check` passed.
- [Current stage and remaining work](CURRENT_STAGE.md) lists the feature groups and release blockers. Live public HTTPS and the no-box visual state were not re-tested in a browser during this final status pass.
- No SQLite database, WAL/SHM files, credentials, or test data are included. The recovery stash remains unchanged. No deployment was performed.
