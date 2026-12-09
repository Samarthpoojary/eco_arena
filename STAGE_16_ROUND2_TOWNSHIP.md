# Stage 16 — Round 2 township (team-only map)

Date: 2026-12-07
Status: IN PROGRESS (Stages 1–4 complete; Stages 5–6 pending)

Rules for this build: one stage at a time; Round 1 auction flow is a partner's work and is only touched where needed to open Round 2; no backend, authentication, crisis logic or persistence; nothing invented (recipes, rates, prices, starting balances stay provisional or inactive).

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

## Stage 3 — production and market UI (complete)
Status: COMPLETE (frontend UI only; backend confirmed later)

What was done:
- Updated `eco_arena_round1.js` with 30-box catalog (Boxes 21–30 provisional defaults; Box 3 corrected to Feed Mill + Fruits per organizer guide; Box 21 noted as duplicate, conflict recorded without changing Box 21).
- Updated `round2-handoff.js` with `needsInput()` helper and Stage 3 UI signals (`ready`/`req` card classes).
- Updated `eco_arena.html` build mode: shows `⚠ Missing: <resource>` on cards whose factory has no confirmed recipe and the resource is not in the box's sources. Market mode shows honest prototype state: "No inventory yet. Other teams' listings arrive with the shared market in Stage 3." Production mode explains recipes not confirmed, quantities/rates not provided.
- Updated `SOURCE_OF_TRUTH.md` section 71: Box 3/21 duplicate recorded.
- Updated `PROGRESS.md`: Stage 3 complete.
- UI explains: factory recipe unconfirmed → factory stays inactive; resource type unconfirmed → inputs needed through marketplace; production quantities, rates, and timing not confirmed per organizer.

What remains blocked until backend confirmation:
- Actual production recipes, inputs, outputs, quantities, and rates (guide gives names only).
- Shared marketplace state (requires backend; prototype shows empty/honest state).
- Cancel & Reclaim for separate marketplace (kept per user decision).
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

## Stage 6 — Backend integration handoff/documentation
Status: PENDING (Stages 1–5 complete)

### Objective
Connect `ECOArenaRound2Handoff.setProvider()` from a backend; confirm production recipes, market state, and quantities from the organizer's guide.

### Pending work
- Provide backend `setProvider()` implementation with `getCurrentTeam()`, `getAwardedBox()`, `getSavedState()`, optional `saveState()`, and `subscribe()`.
- Confirm production recipes, inputs, outputs, quantities, and rates from organizer guide.
- Connect shared marketplace state with proper GC and inventory management.
- Implement crisis logic and resolution flow.
- Add population scoring and final summary.

### Deliverables
- Backend provider contract confirmed and wired.
- Production recipes, rates, and timing documented per organizer guide.
- Shared marketplace fully functional with backend state.
- Crisis logic and resolution flow complete.
- Population scoring and final city summary.

## Integration follow-up (2026-12-09)

### Changes made
- The player-facing Round 2 map no longer renders a Reset menu/button or Reset confirmation panel. The separate host-only Reset command remains in `eco_arena_host.html` and its bridge handler.
- Map bootstrap now starts in a gated loading state, distinguishes signed-out, missing-box, unopened-box, and provider/connection-error states, and offers a retry after connection errors. It rejects the default `prototype-local` source because it is not authenticated. A backend `ready` handoff initializes one map team from the returned team and awarded, unlocked box; it does not expose a team switcher.
- The shared township background now renders in every gated state from a generic, empty preview model, never from a saved or session team. The canvas is lightly blurred beneath the status card; HUD, map actions, zoom controls, and build placement remain unavailable until the authenticated `ready` handoff. The authenticated map is unblurred only after validation.
- Browser verification exposed and fixed a renderer error: the ambient car animation referenced lane 3 while only two lanes were defined. The already-configured third outer loop is now included in the road lanes.
- Round 1 player sign-in now fails closed with the clear message **“Round 1 is not open yet.”** Round 1 host and player pages disclose that backend availability control is unavailable. No non-authoritative host toggle was added.
- Repository-wide search of the active player UI found no rank/ranking display. `eco_arena_old.html` is an untracked historical copy and is not the active player page; its prototype Reset remains outside the active UI.

### Diagnosis and backend contract required
- This project contains only static HTML/JavaScript and Markdown; there is no backend source, API client/request, backend provider bootstrap, or Round 1 availability setting. The active map loads `eco_arena_round1.js` then `round2-handoff.js` and immediately calls `ECOArenaRound2Handoff.getSession()` from its inline script. No backend provider calls `setProvider()` before that request. The handoff therefore uses its default `prototype-local` provider: it reads the Round 1 `localStorage` adapter and a team id from `sessionStorage`. That is not authenticated, durable, or cross-device.
- The existing Round 2 provider interface is already documented and was not changed: call `setProvider()` before the map's inline bootstrap; provide `getCurrentTeam()` returning `{id, name}` or `null` for signed-out/invalid/expired sessions, `getAwardedBox()` returning `{boxId, land, houseTiers, factory, resource, unlocked}` or `null`, and `getSavedState()`. The box must use `unlocked: true` only after the backend confirms it is opened. Reject failed network/service requests so `getSession()` can report `error`. The backend developer must map the real auth/session service to these existing methods and load its provider after the handoff script and before the map bootstrap. This repository does not establish a provider script path, route, or other response fields; none are proposed here.
- Round 1 currently signs players in by comparing a team code against browser-local `ECOArenaRound1` state. There is no host open/close control or server-side authorization. To support host-controlled availability, the backend must persist Round 1 as closed when no explicit host-open action has occurred; authorize only the host to change that state; expose the authoritative current availability to player and host pages; reject player sign-in and every protected Round 1 action server-side while closed; and make changes apply across sessions/devices. The exact routes, payload field names, and auth mechanism must come from the backend developer's existing service contract. Frontend hiding/disabling alone is not enforcement.
- Until that service contract is implemented, the player page is disabled and the host page states that availability control is unavailable. This prevents the local UI from implying that Round 1 is open or that a browser-only toggle would secure it. The requested live host open/close control and backend enforcement remain blocked.

### Verification
- `node --check` passed for `round2-handoff.js`, `eco_arena_round1.js`, and `round2-handoff.test.js`; `node round2-handoff.test.js` passed with 17 assertions, including invalid/expired session and rejected-provider connection error.
- Node parsed inline scripts from `eco_arena.html`, `eco_arena_auction.html`, and `eco_arena_auction_host.html`; an HTTP smoke check returned 200 for all three pages and both adapter scripts.
- Browser test with a mock handoff covered provider missing (real local fallback), checking/loading (pending session), signed-out, missing box, locked box, and valid unlocked team. All denied/loading states had a visible blurred map, correct status card, no action controls, and no test private team name. The valid state was unblurred and showed only the authorized test team. No page errors occurred after the lane fix.
- Static source checks confirmed map `ready` derives the only team from the handoff, player-facing Reset/rank controls are absent from the active map UI, and host-only map Reset remains.
- Backend-issued valid/expired sessions, Round 1 open/closed state, API responses, and actual backend network failures could not be exercised: no backend/provider exists in this project and no application API requests are present in the source. The browser test's backend states were mocked and do not verify a real service. Static local assets and script order were inspected; the expected relative links point to `eco_arena.html` and `eco_arena_auction.html`.
