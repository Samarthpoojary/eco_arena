# Stage 15 — Round 1 physical auction

Date: 2026-12-06
Status: COMPLETE — Stages 15.1–15.4 are implemented and verified.

## 15.1 — Inspect the current Round 1 page and record authoritative data

Status: COMPLETE

### Findings

- `eco_arena_auction.html` exists at the project root and is a single 106,614-byte HTML file with inline CSS and JavaScript. It currently combines the old simulated sealed-bid auction with substantial Round 2 crisis, factory, leaderboard, and township behavior.
- The old player demo fabricates team names, a 10,000 GC purse, seven unrelated packages, package rarity, resource stock, online bids, bot bids, auction timers, fallback awards, scoring, and Round 2 rules. Those are not source data for the physical Round 1 auction.
- The old player page uses legacy host bridge keys `ecoArena.host.snapshot.v1`, `ecoArena.host.command.v1`, `ecoArena.host.ack.v1`, and `ecoArena.host.owner.v1`. Stage 15 must not reuse them.
- `eco_arena_auction_host.html` did not exist in the project. It will be created as a separate Round 1 host page.
- `eco_arena_host.html` is the current map-game host console and uses its own `ecoArena.map.host.*.v1` keys. It is out of scope and must remain unchanged.
- `eco_arena.html` and `eco_arena_old.html` are separate map-game pages and must remain unchanged.
- `PROGRESS.md`, `SOURCE_OF_TRUTH.md`, and root-level Stage 12–14 notes exist. No `AGENTS.md` or mystery-box PDF was found under the project root. The available attachment is “Browser Pages,” not a PDF.
- The exact Round 1 package table supplied in the task is recorded in `SOURCE_OF_TRUTH.md` and will be used verbatim. This records the supplied table; it does not claim the original PDF was inspected.

### Files changed in 15.1

- `STAGE_15_ROUND_ONE_AUCTION.md`
- `PROGRESS.md`
- `SOURCE_OF_TRUTH.md`

### Checks performed

- Listed project-root files and searched recursively for `AGENTS.md`, PDF files, and `eco_arena_auction*.html`.
- Inspected the existing player page, host console, progress record, source of truth, and Stage 12 host-console record.
- Confirmed with source search that the player page contains simulated bid/timer/fallback and Round 2 behavior and uses the legacy `ecoArena.host.*.v1` keys.
- Cross-checked `PROGRESS.md`, this stage note, and `SOURCE_OF_TRUTH.md`: Stage 15 is in progress, 15.1 is complete, the exact 20-box table matches, and 15.2 remains the next step.
- No runtime, browser, syntax, or visual checks were performed in this inspection-and-documentation stage.

## 15.2 — Build the Round 1 player and host experience

Status: COMPLETE

- Added `eco_arena_round1.js` as the Round 1 data/state adapter. It owns the exact 20-box catalog and stores Round 1 state under only `ecoArena.round1.auction.state.v1`.
- Replaced the old simulated-auction and embedded Round 2 flow in `eco_arena_auction.html` with searchable team-name sign-in, current-package display, award notification, one-time unboxing, eight-item inventory, and a Round 2 handoff placeholder. Players select a team name and must enter the code issued to that same team.
- Created `eco_arena_auction_host.html` as a separate host desk. The host can add teams up to 20, issue unique demo codes, edit team names, search/select eligible winners, set a base price, show a package, confirm a physical sale, mark a package unsold, and review event history.
- Host sale recording requires confirmation and validates package/team eligibility and a non-negative whole-number amount. No minimum relationship between the final amount and base price is imposed.
- The host’s one-box-per-team limit is visibly labelled as a prototype default. Add team is disabled at the 20-team limit.
- `eco_arena.html`, `eco_arena_host.html`, and `eco_arena_old.html` were not edited.

### Files changed in 15.2

- `eco_arena_round1.js`
- `eco_arena_auction.html`
- `eco_arena_auction_host.html`

### Checks performed in 15.2

- `node --check` passed for the shared Round 1 adapter.
- Node `vm.Script` parsed the single inline script in each Round 1 HTML page.
- A Node adapter assertion passed for all 20 exact factory/resource pairs, Land 1, house tiers 1–5, and the isolated storage key.
- Same-origin browser checks on `http://127.0.0.1:8774` verified adding teams through 20, unique codes, disabling Add team at the limit, searchable winner selection, package display, confirmed sale, duplicate-award prevention, unsold handling, player package refresh, retained award inventory, and one-time unboxing.
- The player page rejected an invalid team code with a clear message.
- Player sign-in search matched `tEaM 17` case-insensitively and narrowed the 20-team list to the matching name. A no-match query showed an empty-state option and cleared any old selection/code.
- Selecting Team 17 with Team 2’s code was rejected; selecting Team 17 with its own code signed in as Team 17. The player page did not reveal the game panel on mismatch.
- Host/player layout was checked at 1440×900; the player controls were measured centered in the viewport. The player layout was visually inspected at 390×844 and remained usable.
- The player, host, and adapter each returned HTTP 200 from the local test server.

## 15.3 — Verify and hand off

Status: COMPLETE

- Browser verification is complete in one browser profile and origin. It does not establish cross-device synchronization.
- `node --check 'C:\Users\HP\Documents\IEEE\SB Collab\ECO-ARENA\eco_arena_round1.js'` passed. A PowerShell here-string piped to `node` parsed one inline script from each Round 1 HTML page using `vm.Script`.
- A Node adapter assertion passed for all 20 exact factory/resource pairs, Land 1, house tiers 1–5, and `ecoArena.round1.auction.state.v1`.
- The local static server was started with `python -m http.server 8774 --bind 127.0.0.1`. `curl.exe -sS -o NUL -w ...` returned HTTP 200 for `eco_arena_auction.html`, `eco_arena_auction_host.html`, and `eco_arena_round1.js`.
- Browser checks at `http://127.0.0.1:8774` verified host team setup (20 teams, unique codes, Add team disabled at the limit), case-insensitive player team search, selected-team/code matching, current package, confirmed physical sale, duplicate-award prevention, unsold handling, award visibility, eight-item inventory, and one-time unboxing. Invalid and mismatched codes were rejected.
- Host/player layout bounds were checked at 1440×900; the player controls were visually inspected at 390×844.
- Protected map-page SHA-256 values match the recorded pre-Stage 15 baselines:
  - `eco_arena.html`: `272D4C5A50C3BAE247159C8B0066386F9BCED730A1B5BFFCCC4E4629798320C5`
  - `eco_arena_host.html`: `ED080D91DD387858B6FD2F1EE1E8C191D99D56A98D5B071050E77C75CA528182`
  - `eco_arena_old.html`: `D9B20080585C18105178CC7E1CD0D3B9066E290391AD40BC6FB54EC3963C7BB2`
- The temporary test server on port 8774 was stopped; `Get-NetTCPConnection -State Listen -LocalPort 8774` returned no listener.
- Test-created teams, awards, and history were cleared from the browser’s local Round 1 state after verification; the player now shows the empty setup state.
- `PROGRESS.md` and `SOURCE_OF_TRUTH.md` were cross-checked against this stage record.

### Files changed across Stage 15

- `eco_arena_round1.js`
- `eco_arena_auction.html`
- `eco_arena_auction_host.html`
- `STAGE_15_ROUND_ONE_AUCTION.md`
- `PROGRESS.md`
- `SOURCE_OF_TRUTH.md`

### Remaining work and next step

- The original mystery-box PDF was unavailable; the prompt’s exact table is implemented, without claiming PDF inspection.
- Authentication, durable storage, and separate-device synchronization remain for the backend developer. This prototype is same-browser/same-origin only.
- Confirm with organizers whether the one-box-per-team limit and any relationship between base and final prices are official rules. No default prices, budgets, or minimum sale rule were invented.
- At completion of 15.3, no additional frontend work from 15.1–15.3 remained. Stage 15.4 below was opened after the host roster requirements changed.

## 15.4 — Remove the fixed team cap and add a host planning target

Status: COMPLETE

### User decisions

- The default planning target is 20, but it is informational only and does not limit the roster.
- The host can add or delete teams at any time; there is no configured roster maximum.
- Teams with awarded boxes cannot be deleted, preserving existing sale assignments.

### Implementation

- Replaced the fixed 20-slot state model with a dynamic team roster and a host-editable planning target.
- Added add/delete actions and retained unique team identifiers after deletions.
- Added a state migration from the prior Round 1 v1 localStorage key and v1 schema, preserving configured teams and auction results.
- Files changed in 15.4: `eco_arena_round1.js` and `eco_arena_auction_host.html`.

### Checks performed and results

- `node --check '.\eco_arena_round1.js'` passed. Node `vm.Script` parsed the inline scripts in `eco_arena_auction.html` and `eco_arena_auction_host.html`.
- A Node adapter harness passed v1-to-v2 migration with a preserved award, 25-team roster, target changes independent of roster size, add/delete/cancel behavior, and the awarded-team deletion guard.
- Started the local server with `python -m http.server 8774 --bind 127.0.0.1`. `curl.exe -sS -o NUL -w '%{http_code} %{url_effective}`n' <URL>` returned HTTP 200 for `eco_arena_auction.html`, `eco_arena_auction_host.html`, and `eco_arena_round1.js`.
- In the same-browser browser test, the host target was set to 5 and 21 teams were added with unique codes; Add team remained enabled beyond 20. The player searched for Team 21 and signed in with that team's code.
- The host deleted unawarded Team 21 after confirmation; the player page noticed the roster change and signed the now-removed team out. After a sale was recorded to Team 1, its Delete control was disabled.
- At 1440×900, the team-management panel and target controls fit within the host layout without overflow. The desktop viewport was measured after the browser behavior checks.
- Test state was cleared from `ecoArena.round1.auction.state.v2`; the host returned to 0 teams and the default target of 20. The player had no team options.
- Final SHA-256 checks match the pre-Stage 15 values for `eco_arena.html`, `eco_arena_host.html`, and `eco_arena_old.html` (values recorded in 15.3 above); these protected map pages remain untouched.
- The temporary HTTP server was stopped, and a listener check confirmed port 8774 was no longer open.

### Remaining work and next step

- No additional Round 1 frontend work is pending in this stage. Backend authentication, durable storage, and separate-device synchronization remain outside scope.
- The original mystery-box PDF was not available; the task-provided 20-box table remains the implemented reference, without claiming PDF inspection.
- Confirm with organizers whether the one-box-per-team limit and any relationship between base and final prices are official rules. No default prices, budgets, or minimum sale rule were invented.
- Continue with the separate backend work when ready; do not treat this local bridge as synchronized or durable.
