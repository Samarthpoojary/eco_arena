# Stage 16 — Round 2 township (team-only map)

Date: 2026-12-07
Status: IN PROGRESS (Stages A–D test refresh complete; gameplay-rule and deployment work pending)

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
Status: IN PROGRESS (Stages A–C complete; Stage D integration-test refresh complete; game-rule and deployment work pending)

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
- Remaining: organizer-confirmed starting resources are absent, so new teams have no GC or inventory and cannot build/trade until an approved funding/setup rule exists. Existing displayed/server-enforced build costs remain prototype defaults and still need organizer confirmation. Stage D's test-contract refresh is now recorded below; game-rule and deployment work remains pending.

### Stage D — Current-contract backend integration test (complete for this task)
- Replaced the obsolete `X-Eco-Session` test flow in `stage6-backend.test.js` with an HTTP client that retains server-issued cookies, sends the HttpOnly `eco_session` cookie and matching `X-CSRF-Token`, checks CSRF and same-origin rejection, and never expects raw session tokens in JSON.
- The test covers closed-by-default Round 1, host open/close, host/player route boundaries, distinct player sessions, locked/opened boxes, team-only Round 2 reads and resets, empty initial resources, and state fields after a server restart. A test-only SQLite fixture seeds synthetic values solely to exercise persistence; no gameplay API or game rule is added.
- Inactive-rule checks assert empty `RECIPES`/`CRISES`, HTTP 409 for production with no state change, an empty host crisis catalog, and HTTP 400/no township effect for an unknown crisis.
- `node stage6-backend.test.js` passed 57 assertions using a temporary SQLite database; its temporary DB directory is removed in `finally`. The test also checks the health endpoint and Round 1 SSE notification.
- Regression run: `node stageB-auth.test.js` passed 41 assertions; `node stageC-backend.test.js` passed 21 assertions; `node round2-handoff.test.js` passed 17 assertions. JavaScript syntax checks passed.
- Same-browser browser flow against a separate temporary backend: host signed in, opened Round 1, created a team and code, recorded a Box 01 award, and player signed in, opened the box, then loaded only that team's unblurred Round 2 map (GC 0). Temporary DB/server were cleaned up.
- Browser limitation found: `eco_arena_auction_host.html` and `eco_arena_auction.html` still show static “Local/Same-browser prototype” and local-storage/non-secure-code notices even while the backend is connected. The workflow worked, but this copy is misleading and was not changed in this test-only task. Browser coverage used one browser profile and loopback HTTP; separate-device behavior and production TLS/Secure-cookie deployment were not checked.

### Remaining gameplay-rule and deployment work (not started)
- Activate production only after organizers confirm recipes, outputs, rates, and timing.
- Implement crisis effects and scoring only after organizers confirm those rules.
- Complete any remaining deployment/live-browser checks without exposing cross-team private map state.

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
