# ECO ARENA — Source of Truth

Last updated: 2026-12-08 (Round 1 catalog cross-checked against the revised guide)
Related: [PROGRESS.md](PROGRESS.md) · [Handoff 2026-12-06](HANDOFF_2026-12-06_ARTIFACT_AND_PROMPTS.md) · [Stage 15](STAGE_15_ROUND_ONE_AUCTION.md) · [Stage 16](STAGE_16_ROUND2_TOWNSHIP.md)

## 1. Confirmed rules and organizer decisions
Priority: (1) latest organizer update, (2) 20-team target, (3) earlier docs where no conflict, (4) labelled prototype defaults.
- The default Round 1 planning target is 20 teams. It is not a roster cap; the host can change it, add teams without a fixed maximum, and delete teams that have not received an award.
- A team with an awarded box cannot be deleted. This preserves recorded sale assignments.
- The Round 2 map prototype uses the same land type for every team; its current label, **Common Township Land**, is provisional. This is separate from the Round 1 auction package named **Land 1**.
- Round 1 is a physical auction. The website displays the host-selected package and opening/base price; bidding happens in person and is not entered online. The host manually records the winning team and final sale amount.
- Each Round 1 box contains exactly eight items: House Tiers 1–5, Land 1, one factory, and one resource. The combinations below follow the revised organizer guide, with the Box 3 correction applied: the guide lists Cow farm, but the organizer corrected it to Fruits. Box 21 remains unchanged, so the two boxes have the same factory-resource pairing.

### Round 1 physical-auction boxes

| Box | Land | Factory | Resource |
|---:|---|---|---|
| 1 | Land 1 | Dairy | Bamboo |
| 2 | Land 1 | Bakery | Sugarcane |
| 3 | Land 1 | Feed mill | Fruits |
| 4 | Land 1 | Sugar factory | Wheat |
| 5 | Land 1 | Furniture | Cotton |
| 6 | Land 1 | Textile | Wood |
| 7 | Land 1 | Paper | Cotton |
| 8 | Land 1 | Jam and juice | Wheat |
| 9 | Land 1 | Oil | Cotton |
| 10 | Land 1 | Dairy | Wood |
| 11 | Land 1 | Bakery | Fruits |
| 12 | Land 1 | Feed mill | Bamboo |
| 13 | Land 1 | Sugar factory | Bamboo |
| 14 | Land 1 | Furniture | Bamboo |
| 15 | Land 1 | Textile | Groundnut |
| 16 | Land 1 | Paper | Wood |
| 17 | Land 1 | Jam and juice | Bamboo |
| 18 | Land 1 | Oil | Bamboo |
| 19 | Land 1 | Dairy | Fruits |
| 20 | Land 1 | Bakery | Cotton |
| 21 | Land 1 | Feed mill | Fruits |
| 22 | Land 1 | Sugar factory | Wood |
| 23 | Land 1 | Furniture | Fruits |
| 24 | Land 1 | Textile | Fruits |
| 25 | Land 1 | Paper | Fruits |
| 26 | Land 1 | Jam and juice | Wood |
| 27 | Land 1 | Oil | Sugarcane |
| 28 | Land 1 | Dairy | Cotton |
| 29 | Land 1 | Dairy | Sheep farm |
| 30 | Land 1 | Oil | Fruits |

- One box per team is a **prototype default** for preventing duplicate awards; it is not an organizer-confirmed auction rule.
- The existing project currency label is Green Coins (GC), which the Round 1 host uses for manually entered opening/base and final sale amounts. No default price, team starting budget, bidding increments, minimum-sale relation, or automated winner rule is supplied.
- Round 1 team-code sign-in and the host/player data bridge are prototype-only. The current adapter uses `ecoArena.round1.auction.state.v2` in same-browser `localStorage` and migrates the prior `.v1` state; codes are not secure authentication, state is not durable, and separate devices do not synchronize.
- Implementation validation, not an organizer rule: base and final amounts are non-negative whole GC values. The final amount is not constrained to meet or exceed the base price because no such auction rule was supplied.
- House population ranges (organizer draft): T1 2–5, T2 5–15, T3 15–40, T4 50–150, T5 150–300. Do not infer capacity, occupancy, growth, production or scoring.
- Legacy/reference factory — resource/source labels, kept verbatim and separate from the Round 1 box table: Dairy—Cow farm; Bakery—Poultry; Feed mill—Sheepfarm, cotton; Sugar factory—Wheat production; Furniture—Sugarcane; Water purification—Wood; Textile—Bamboo; Paper—Fruits; Jam and juice—Sunflower, groundnut; Oil—Tablet; Hospital—no resource listed. Not corrected, not confirmed as recipes.
- Currency: Green Coins (GC). Competition points are separate from GC.
- Marketplace: shared by all teams; purchase is atomic (validate, then update buyer GC, seller GC, buyer inventory, listing quantity together; any failure changes nothing). No negative GC or inventory; no overselling.
- **Cancel & Reclaim** is kept: reserved stock returns to the seller exactly once; cancelled/closed listings cannot be bought or reclaimed.
- Not in scope until rules are confirmed: commissions, passive income, land bonuses, crises, surprise events, final scoring, Round One carry-over.

## 2. Retired rules (do not reintroduce)
Five land types (Water, Electricity, Factory, Agriculture, Commercial), their facility lists/bonuses, WU/EU/FU/GU/PU resources, 10-team target, Budget-only currency. Older docs and the first artifact version use these; treat them as history.

## 3. Provisional defaults — "Prototype default — subject to change"
The following are historical Round 2/reference-artifact assumptions only. They do not apply to the Round 1 physical-auction packages above. They were implemented only in the reference artifact (not verified in the Phaser project):
- House costs 10/20/35/55/80 GC (T1–T5); factory 45 GC; source 25 GC.
- One of each building per box.
- Start: 150 GC and 4 units of each source item per team (teams 19–20 have deliberately incomplete boxes; Hospital has no source item).
- Seed: House T1 at plot 2,2 and T2 at plot 4,2 for every team, placed through the normal build function. No factory/source seeded.
- Demo production: source adds 2 of each of its items; factory consumes 1 of each source item and makes 1 "<Factory> output". Houses produce nothing. Recipe is invented.
- Sample listings: teams 1–5 list their own source item (qty 2–4, price 3–6 GC).
- Team-to-box pairing (team i gets draft factory i mod 11) is illustrative only.
- 8×8 grid with a road cross (x=3, y=3) and two ponds is a design choice, not a rule.

## 3b. Round 2 handoff interface (Stage 16.1)
- `round2-handoff.js` exposes `window.ECOArenaRound2Handoff`. `getSession()` returns a Promise of `{status, source, team, box, saved, message}`; status is `ready`, `no-team`, `no-box`, `locked` or `error`.
- “Unlocked” is interpreted as the awarded box having been opened in Round 1 (`award.opened === true`). Confirm this meaning before relying on it as an organizer rule.
- Prototype fallback (same browser only, not secure, not synced): team id in `sessionStorage` key `ecoArena.round2.session.v1`, box data read from `ecoArena.round1.auction.state.v2`. Round 2 has no saved state yet.
- Backend contract: `setProvider({source, getCurrentTeam(), getAwardedBox(), getSavedState(), saveState?(), subscribe?()})`; each getter may return a value or a Promise. `getAwardedBox()` returns `{boxId, land, houseTiers, factory, resource, unlocked}`.
- Box contents shown to Round 2: five house tiers (population range display-only), land, factory, and resource. Factory recipes remain an empty config because none are confirmed; a factory with no recipe must show as inactive.

### Recorded conflicts (not resolved by guessing)
1. The revised organizer guide supplies the 30-box table above. Box 3's organizer correction and its duplicate of Box 21 are recorded in conflict 5.
2. `eco_arena.html` assigns factories by team number (11 pairs, `i mod 11`) and uses invented prices; Stage 2 replaces this with the awarded box.
3. Label spelling differs between the map page (Sheepfarm, Wheat production, cotton) and Round 1 (Sheep farm, Wheat, Cotton). Round 1 spellings are used for Round 2 until the guide says otherwise.
4. Whether a resource label (Cow farm, Poultry, Bamboo…) is an input item, a source building, or both is unconfirmed; items carry `classification: “unconfirmed”`.
5. The revised guide lists Box 3 as Feed mill + Cow farm. The organizer corrected it to Feed mill + Fruits; Box 21 remains Feed mill + Fruits, so the pairing is duplicated. The adapter and table apply the correction without changing Box 21.
6. Project-root inspection on 2026-12-06 found `eco_arena_auction.html` (21,990 bytes) to be the current Round 1 player page: it contains team sign-in and the “Open your box” action. `eco_arena_auction_1.html` is not present. Confirmed for Stage 1 setup; do not infer a different page from earlier attachment names.

## 4. Open questions for the event planners
1. Are "Cow farm", "Poultry", "Wheat", "Cotton" and the other Round 1 resource labels inventory items, resource sources, or both?
2. What team-code/authentication and durable storage service will the backend provide?
3. Is the one-box-per-team limit confirmed, or only a prototype default?
4. Should a final physical sale amount be constrained relative to the opening/base price? No such validation rule was supplied, so none is assumed.
5. Round 2 production recipes, starting budgets, building costs, and scoring remain unresolved unless separately confirmed for that game.
6. Is Cancel & Reclaim confirmed for the separate marketplace? (Kept per user decision.)

## 5. Project locations (from the user's prompts; not verified from this chat)
- Phaser AE project (generated; work in place): `C:\Users\HP\Documents\IEEE\SB Collab\ECO-ARENA-PHASER-AE\eco-arena-round-2`
- Legacy non-Phaser prototype (tests in `tests/gameEngine.test.mjs`): `C:\Users\HP\Documents\IEEE\SB Collab\ECO-ARENA` (or at the top level of ECO-ARENA-PHASER-AE; identify before editing). **Read-only unless a task explicitly targets it.**
- Art reference (read-only): exported HTML at `ECO-ARENA-PHASER-AE\rfrns\ECO ARENA · Isometric.html` per the last prompt. **Warning:** if it was exported before 2026-12-06 it is the old five-land version; re-export from the artifact.
- Reference artifact (hosted, needs claude.ai login): https://claude.ai/artifact/WDWrKMec1AYQ2rp2qfp3wm
- Do not use the open-source `phaser` npm package in the Phaser AE project.

## 6. Current features, known issues, not implemented
Current player and host-console integration (2026-12-06):
- Stage 15.4 is complete. The host can set an informational team target (default 20), add teams without a fixed maximum, and delete teams that have not received an award. Same-browser checks covered 21 teams, player sign-in, roster changes, awarded-team deletion protection, and desktop layout. See [STAGE_15_ROUND_ONE_AUCTION.md](STAGE_15_ROUND_ONE_AUCTION.md).
- `eco_arena_round1.js` is the shared Round 1 adapter and uses `ecoArena.round1.auction.state.v2`, distinct from both legacy `ecoArena.host.*.v1` and current-map `ecoArena.map.host.*.v1`. It migrates the previous Round 1 v1 schema, then stores teams, the planning target, package status/base prices, current package, awards/opened state, and event history. It remains same-browser/local-only until the backend developer replaces the adapter.
- The host can set an informational team-count target (default 20), add teams without a fixed maximum, and delete teams that have not received an award. It can issue unique demo codes, search/select eligible winners, display a package after a host-set base price, confirm a manually entered physical sale, mark a package unsold, and review recorded events. Event history records actions entered by the host; it does not fabricate bidding details.
- Player sign-in filters the host’s configured team names as the player types, offers the matching names in a dropdown, and requires the entered demo code to belong to the selected team. Unknown codes and codes belonging to another selected team are rejected. An awarded team can open its box once and see exactly eight inventory entries; house ranges are display-only. The host’s one-box-per-team limit remains a labelled prototype default.
- Stage 15.1–15.4 checks passed using one browser profile and origin. Stage 15.4 verified a 21-team roster with target 5, searchable player sign-in for Team 21, player sign-out after deleting that unawarded team, and protection against deleting an awarded team. The adapter migration and guard checks passed; the test state was cleared afterward. The local bridge is not a backend and no separate-device synchronization was tested or claimed. The referenced PDF remained unavailable; the prompt’s table was implemented and checked.
- `eco_arena.html` is the current map game. Its 20-team data (`name`, `box`, `gc`, `inv`, and `b`) remains in the page's in-memory JavaScript state. Stage 14 adds a separate temporary host bridge that publishes a roster snapshot but does not persist the game itself.
- The pre-Stage 15 version of `eco_arena_auction.html` used legacy `ecoArena.host.*.v1` keys; the current Round 1 page no longer reads or writes those keys. The old simulated online bids, timers, and embedded Round 2 gameplay were removed from the active Round 1 page.
- `eco_arena_host.html` uses separate `ecoArena.map.host.snapshot.v1`, `ecoArena.map.host.command.v1`, `ecoArena.map.host.ack.v1`, and `ecoArena.map.host.owner.v1` keys for the current map game. It does not write to the legacy auction command key or the Round 1 state key.
- The host displays the map game's actual team names, box contents, GC, inventory, buildings, and selected team. It exposes only `reset-game`, which invokes the map page's existing reset action. Auction, physical-award, crisis-round, readiness, and points features remain unavailable in the map game.
- Stage 14 browser verification is still in progress; see [STAGE_14_HOST_GAME_INTEGRATION.md](STAGE_14_HOST_GAME_INTEGRATION.md) before treating the map bridge as verified.
- Any browser bridge is temporary and same-browser/same-origin only. It is not a backend, durable save, or separate-device synchronization. `file://` storage behavior is not guaranteed.
- The map game's roster is a 20-team simulation in one page session, not 20 independently connected players. It tracks each simulated team's own current prototype state, but it does not track auction readiness, event phases, or competition points.

Reference artifact (single canvas HTML, **not Phaser**, not a replacement for it):
- Works as written (untested): 20-team switcher with box; Build menu with house ranges; green/red preview with ghost building; build validation; demo production with before/after; list/buy/Cancel & Reclaim; history; reset with confirmation; animated shoreline, cars, walkers, birds, smoke.
- Not implemented: persistent save, box editor/config file, demolition, scoring, crises, touch-specific controls, automated tests, keyboard plot selection.
- Likely issues (unverified): rules and drawing share one file; every team gets the same seeded plots; buying another team's source item is mostly useless to a team's own factory; canvas redraws every frame (may be heavy on old laptops); hover preview needs a mouse.
Phaser project: **current state unknown to this session.** Inspect it; do not trust earlier summaries.

## 7. How to run, and checks that actually passed
- Artifact: open the link above in a browser (login required), or save the exported HTML and open it locally.
- Phaser project: follow its `AGENTS.md`/`CLAUDE.md`. Commands not known to this session; do not guess.
- Stage 15 checks actually passed: Node syntax checks for the adapter and both pages’ inline scripts; adapter assertions for all 20 exact box combinations and isolated storage; v1-to-v2 migration, roster, target, deletion, and award-guard assertions; HTTP 200 for the player page, host page, and adapter; same-origin browser tests for team setup, searchable player sign-in and matching-code validation, package display, sale/unsold, award, unboxing, event history, and invalid-code rejection. Stage 15.4 also verified 21 teams while the target was 5, deletion of an unawarded team, player sign-out after deletion, and awarded-team deletion protection. Host layout bounds were checked at 1440×900 and player controls visually checked at 390×844. Protected map-page hashes match their pre-Stage 15 values, test state was cleared, and the temporary server was stopped. See [STAGE_15_ROUND_ONE_AUCTION.md](STAGE_15_ROUND_ONE_AUCTION.md) for the recorded results.
- No Phaser-project build, latest artifact test suite, or project-wide automated test runner was run in Stage 15. The referenced mystery-box PDF was not available.

## 8. Next recommended steps
1. Inspect the Phaser project; run its documented build and tests and record the baseline.
2. Re-export the latest artifact HTML into `rfrns/` as read-only art reference.
3. Run the latest Claude Code prompt (continue in place; validated seeded houses; tests for atomic purchase, last-unit race, closed-listing reclaim, cancel-once, per-team affordability).
4. Open the game at a desktop landscape size, inspect, and record window size.
5. Send section 4 to the organizers.
