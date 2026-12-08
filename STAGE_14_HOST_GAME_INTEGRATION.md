# Stage 14 — Connect host console to the current map game

Date: 2026-12-06
Status: IN PROGRESS

## 14.1 — Inspect current game and existing host bridge

Status: COMPLETE

### Findings

- `eco_arena.html` is the current map game. Its `T` array contains 20 teams with live `name`, `box`, `gc`, `inv`, and `b` data; `a` identifies the selected team. The current player page stores this state only in JavaScript memory and does not publish shared state or consume host commands.
- `eco_arena.html` exposes existing game actions for build, market, production, history, team selection, and reset. Build, market, and production have their own game validation. Its reset action calls the existing `init()` sample setup.
- `eco_arena_auction.html` is a separate auction/Round 2 prototype. It publishes simulated auction/round data and consumes auction, physical-award, round-end, and restart commands through legacy `localStorage` keys:
  - `ecoArena.host.snapshot.v1`
  - `ecoArena.host.command.v1`
  - `ecoArena.host.ack.v1`
  - `ecoArena.host.owner.v1`
- `eco_arena_host.html` reads and writes the first three legacy keys and links to `eco_arena_auction.html`. Its current controls are open/close auction, physical-challenge award, end round, and restart. The current map game has no auction, physical-challenge, crisis-round, readiness, or points model for those controls to invoke.
- `eco_arena_old.html` is the older canvas page; it remains untouched. `PROGRESS.md`, `SOURCE_OF_TRUTH.md`, `STAGE_12_HOST_CONSOLE.md`, and `STAGE_13_MAP_ZOOM.md` confirm the project history and root-level stage-note convention.
- No `AGENTS.md` or `rfrns/` directory was present in the project root.

### Files inspected

- `eco_arena.html`
- `eco_arena_auction.html`
- `eco_arena_host.html`
- `eco_arena_old.html`
- `PROGRESS.md`
- `SOURCE_OF_TRUTH.md`
- `STAGE_12_HOST_CONSOLE.md`
- `STAGE_13_MAP_ZOOM.md`

### Files changed in 14.1

- `PROGRESS.md`
- `SOURCE_OF_TRUTH.md`
- `STAGE_14_HOST_GAME_INTEGRATION.md`

### Checks and limits

- Confirmed page roles, state fields, supported current-game actions, and exact legacy bridge keys by inspecting the project files and searching their source.
- No runtime, syntax, or browser checks were performed in this inspection-only stage.
- No gameplay rules changed. The host bridge implementation and same-browser browser verification remain.

## Remaining work

### 14.2 — Add a separate current-map bridge and accurate host roster

Status: COMPLETE

- Added map-only `ecoArena.map.host.*.v1` state, command, acknowledgement, and owner keys in `eco_arena.html`; the auction prototype's `ecoArena.host.*.v1` keys and page were not changed.
- The map page publishes the actual 20 entries from `T`: team name, box/facility/source, GC, inventory, buildings, and current team selection. It still keeps the game itself in memory.
- The map page accepts only version-1 `eco-arena-map` commands targeted to its current owner tab, checks timestamp freshness, rejects unsupported actions, and acknowledges the result. The only supported host command is `reset-game`, which calls the same `resetGame()` action as the player UI.
- Reworked `eco_arena_host.html` to link to the current map page, render actual team data without readiness/auction/points/status estimates, and distinguish connected, disconnected, and active legacy-auction state. The old auction-only host controls were removed; only the existing map reset remains.
- Updated the source-of-truth note to distinguish the current map game from the separate auction prototype and accurately describe the temporary bridge.

Files changed in 14.2:

- `eco_arena.html`
- `eco_arena_host.html`
- `SOURCE_OF_TRUTH.md`
- `PROGRESS.md`
- `STAGE_14_HOST_GAME_INTEGRATION.md`

Checks performed:

- Parsed both inline scripts with Node's `vm.Script`; both passed. Command:

  ```powershell
  @'
  const fs = require('fs');
  const vm = require('vm');
  for (const file of ['eco_arena.html', 'eco_arena_host.html']) {
    const html = fs.readFileSync(file, 'utf8');
    const matches = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
    if (!matches.length) throw new Error('No inline script in ' + file);
    matches.forEach((match, index) => new vm.Script(match[1], {filename: file + '#' + index}));
    console.log(file + ': ' + matches.length + ' inline script(s) parse');
  }
  '@ | node
  ```

- `python -m http.server 8771 --bind 127.0.0.1` served both pages. `Invoke-WebRequest -UseBasicParsing` returned HTTP 200 for `http://127.0.0.1:8771/eco_arena.html` (32,862 bytes) and `http://127.0.0.1:8771/eco_arena_host.html` (21,012 bytes).
- Opened both pages in the integrated browser at that same origin. The host showed **Connected to current map game**, rendered 20 rows, showed the map page's live team/box/GC/inventory/building values, and identified Team 01 as selected.
- Full command, stale/invalid-command, legacy-auction coexistence, and map interaction checks remain for 14.3.

### 14.3 — Verify same-browser connection and interactions

Status: IN PROGRESS

#### Checks performed (2026-12-06)

- Re-ran the Node `vm.Script` check documented in 14.2. Result: `eco_arena.html: 1 inline script(s) parse` and `eco_arena_host.html: 1 inline script(s) parse`.
- Re-ran this PowerShell HTTP check against the server started with `python -m http.server 8771 --bind 127.0.0.1`:

  ```powershell
  $pages = @('eco_arena.html', 'eco_arena_host.html')
  foreach ($page in $pages) {
    $response = Invoke-WebRequest -UseBasicParsing -Uri ('http://127.0.0.1:8771/' + $page)
    Write-Output ($page + ': HTTP ' + [int]$response.StatusCode + ', ' + $response.RawContentLength + ' bytes')
  }
  ```

  Result: HTTP 200 for `eco_arena.html` (32,862 bytes) and `eco_arena_host.html` (21,162 bytes).
- Opened `eco_arena.html` and `eco_arena_host.html` in separate tabs in the same Chrome profile at the same origin. The host displayed **Connected to current map game**, rendered all 20 teams, and showed the actual Team 01 values (120 GC, Cow farm inventory × 1, Houses Tier 1 and 2, selected in the map game). It displayed no auction readiness, event phase, or points values.
- Inspected the host at a 1920×1080 desktop viewport. The connection status, current-game panel, reset control, and roster were present; all roster columns fit the 1155px table width. The 20-row roster continues below the viewport and is vertically scrollable.
- Clicked **Reset map game** in the host and confirmed the in-page prompt. The map showed `Prototype reset`; the host acknowledged `Map game reset using its existing Reset action.` The host briefly showed **Disconnected** while the map tab was in the background, then showed **Connected to current map game** after returning to the map tab, which published a fresh snapshot.
- In the map game at 1920×1080, Zoom in changed the map label from 100% to 120%; Fit restored 100%. The full island, coast, and special plots remained visible at Fit. The HUD remained at screen bounds `10,95` and the bottom action bar at `0,1002` while zooming.
- Clicked a gold-dashed shallow-water plot using screenshot pixel coordinates `(498, 289)` from a 1536×864 screenshot. The game displayed `Special shallow-water plot: available`.

#### Not yet verified

- Stale/invalid command rejection and active legacy-auction detection/coexistence were not exercised in the browser.
- Build selection/placement was not completed. Chrome reported user input interruptions on two attempts to select House Tier 3; no placement was made. Do not count this as a passed build check.
- No source files were changed during this verification update. Documentation files changed: `STAGE_14_HOST_GAME_INTEGRATION.md` and `PROGRESS.md`.

#### Remaining work

- Verify stale/invalid commands and unsupported legacy-auction detection without changing game state.
- Complete a build interaction check when browser UI input is available.
- Consider whether the brief background-tab disconnect warrants a bridge freshness/ownership adjustment; keep any change scoped to preserving accurate connection status and same-browser behavior.
- Reconcile the results here and in `PROGRESS.md` before deciding whether Stage 14 can be marked complete.

## Next step

Complete the remaining safe browser checks and review the observed background-tab connection behavior. Keep Stage 14 in progress until the remaining checks are resolved.
