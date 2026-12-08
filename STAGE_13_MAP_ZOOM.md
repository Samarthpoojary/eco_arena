# Stage 13 — Map fit and zoom

Date: 2026-12-06
Status: COMPLETE

## 13.1 — Project inspection and visual baseline

Status: COMPLETE

Confirmed project paths and responsibilities:

- `eco_arena.html` is the current full-screen canvas game. It was updated on 2026-12-06 and contains the land, beach, shallow-water plots, plot selection feedback, and animated road traffic.
- `eco_arena_old.html` is the older canvas page; it is not the target for this change.
- `eco_arena_auction.html` is a separate auction and Round 2 prototype with an SVG township. It is not the full-screen map described in this task.
- `eco_arena_host.html` is the existing host console. It is not being changed.
- Progress, source-of-truth, and stage notes are stored at the project root. `STAGE_12_HOST_CONSOLE.md` establishes the root-level stage-note naming pattern.
- No `AGENTS.md` or `rfrns/` directory was present.

The current map renderer uses a fixed full-screen canvas. `lay()` sizes its tile scale for a broad outer grid, including decorative sea, while the actual land and marked beach/shallow-water plots occupy less of the viewport. Existing `why()`, `pick()`, and `draw()` code provides plot feedback; `CAR`, `PED`, and `step()` handle road movement. These behaviors are to be preserved.

### Baseline checks

- Served the folder with `python -m http.server 8770 --bind 127.0.0.1`; `Invoke-WebRequest -UseBasicParsing http://127.0.0.1:8770/eco_arena.html` returned HTTP 200 and 26,320 bytes.
- A prior server on port 8766 returned an empty reply after it stopped; the check was repeated successfully on port 8770.
- Browser visual review at 1365×768: canvas 1365×768, tile scale `TW=88`, HUD bounds y=8–37, action bar bounds y=692–758. The full island and special plot markers were visible, with generous surrounding sea.
- Browser visual review at 1600×900: canvas 1600×900, tile scale `TW=108.3077`, HUD bounds y=8–37, action bar bounds y=824–890. The full island and special plot markers were visible; the map remained surrounded by unused sea.
- The screenshots show that scale responds to viewport size, but there are no map zoom controls and the existing fit allocates substantial space to sea.

Files inspected:

- `eco_arena.html`
- `eco_arena_old.html`
- `eco_arena_auction.html`
- `eco_arena_host.html`
- `PROGRESS.md`
- `SOURCE_OF_TRUTH.md`
- `STAGE_12_HOST_CONSOLE.md`
- `HANDOFF_2026-12-06_ARTIFACT_AND_PROMPTS.md`

Files changed in this stage:

- `PROGRESS.md`
- `STAGE_13_MAP_ZOOM.md`

`SOURCE_OF_TRUTH.md` was not changed because no game rule or provisional rule changed.

## Remaining work

### 13.2 — Responsive map fit and map-only zoom

Status: COMPLETE

- Reworked `lay()` to size the island against the available canvas area between the actual HUD and action-bar bounds, rather than fitting the broad decorative sea grid. The camera fit includes the existing island outline and all marked beach/shallow-water plots.
- Added fixed `+`, `−`, and `Fit` controls with an accessible zoom percentage and limits of 75%–240%.
- Added pointer-wheel zoom anchored under the pointer and limited to the island's map bounds. The wheel handler prevents browser-level zoom while operating on the map.
- Kept the canvas as the sole zoomed layer. HUD, menu/action buttons, map controls, drawing geometry, selection logic, and movement logic remain separate and intact.
- Added layout observation for HUD/action-bar size changes and retained resize-based fit scaling.
- Existing colours, typography, plots, roads, buildings, water and traffic remain unchanged. No rules or provisional values were changed.

Checks performed:

- Parsed the updated inline script with Node's `vm.Script`; passed.
- At 1365×768, initial-fit browser state reported `TW=99.1935`, fit bounds x=67.5–1297.5 and y=57–672, with 100% zoom. Visually checked that the complete island and marked plots remain visible, and the action bar is clear below it.
- The 1600×900 check, button/wheel/Fit behavior, interaction after zoom, and fixed HUD/action-bar positions are reserved for stage 13.3.

Files changed:

- `eco_arena.html`
- `PROGRESS.md`
- `STAGE_13_MAP_ZOOM.md`

### 13.3 — Interaction and viewport verification

Status: COMPLETE

### Checks performed

- Served the project with `python -m http.server 8770 --bind 127.0.0.1`.
- `Invoke-WebRequest -UseBasicParsing http://127.0.0.1:8770/eco_arena.html` returned HTTP 200; response length after the final change was 28,791 bytes.
- Parsed the inline script with this PowerShell here-string piped to Node's `vm.Script`; passed:

  ```powershell
  @'
  const fs = require('fs');
  const vm = require('vm');
  const html = fs.readFileSync('eco_arena.html', 'utf8');
  const match = html.match(/<script>([\s\S]*?)<\/script>/);
  if (!match) throw new Error('Inline script not found');
  new vm.Script(match[1], {filename: 'eco_arena.html'});
  console.log('eco_arena.html inline JavaScript parses');
  '@ | node
  ```

- At 1365×768, Fit produced `TW=99.1935` and island bounds x=67.5–1297.5, y=57–672. The HUD remained y=8–37 and the action bar y=692–758.
- At 1600×900, Fit produced `TW=120.4839` and island bounds x=53–1547, y=57–804. The HUD remained y=8–37 and the action bar y=824–890.
- Visually inspected screenshots at both desktop sizes; the entire island, beach, shallow-water plots, and markers remained visible at Fit.
- At both sizes, `+` changed 100% to 120% and `−` returned to 100%; the HUD/action-bar bounds did not move. Pointer-wheel zoom at the map center changed 100% to 115% while viewport size and device pixel ratio stayed unchanged. Wheel input outside the island bounds did not zoom. Fit restored 100%.
- Verified zoom limits at 75% and 240%; the corresponding limit buttons became disabled. The first automated loop attempted to click past the disabled maximum and timed out; a corrected loop stopped on the disabled state and verified both bounds.
- At 120% zoom, clicking the existing beach and shallow-water plots still reported their existing selection feedback. Selected House Tier 3, saw the existing “Can build here” preview on beach plot `-1,2`, and placed it; the game reported “Built!” and the existing demo balance changed from 120 to 85 GC.
- Keyboard Tab focus showed the gold focus ring. Enter activated Zoom in (100% to 120%) and Fit (back to 100%).
- No project build/test command was available in the project root. Host and auction pages were not modified; this change does not use or alter their same-browser bridge.

## Files changed in stage 13

- `eco_arena.html`
- `PROGRESS.md`
- `STAGE_13_MAP_ZOOM.md`

`SOURCE_OF_TRUTH.md` remains unchanged because no confirmed or provisional game rule changed.

## Remaining work

None for the requested map-fit/zoom scope. Game rules, provisional defaults, backend work, and cross-device synchronization remain outside this frontend change.
