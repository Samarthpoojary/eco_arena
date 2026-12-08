# Stage 12 — Host console and shared-state bridge

Date: 2026-12-06  
Status: Complete

## Starting point

The player page, `eco_arena_auction.html`, kept all runtime state in its in-memory `S` object. It did not use a backend, `localStorage`, or another shared-state transport. Its 20 team entries represent one active player and 19 simulated teams.

## Stage work

### 12.1 — Connecting the existing game state

- Added a read-only snapshot of current phase, readiness, wave/round timer, team assignments, box payments, and scores.
- Added same-origin host commands for opening the auction when all teams are ready, closing the active auction wave, awarding the existing physical-challenge GC amount, ending the crisis round, and restarting the existing demo.
- Added a short player-tab lease so current-version player tabs do not race to publish or consume host commands.
- Kept game transitions and scoring in the player page's existing functions.

Files changed:
- `eco_arena_auction.html`

### 12.2 — Building the host page

- Added a responsive host console with a phase panel, readiness indicator, stage-gated controls, and a 20-team roster.
- Added the physical-challenge award entry using the existing player form, plus the active player's purse alongside box payments and scores.
- Matched the player game's forest/leaf/gold palette and Space Grotesk, Inter, and JetBrains Mono typography.
- Added explicit status copy for simulated teams, unavailable individual bot balances, and same-browser-only synchronization.
- Updated the project progress and source-of-truth notes.

Files changed:
- `eco_arena_host.html`
- `PROGRESS.md`
- `SOURCE_OF_TRUTH.md`
- `STAGE_12_HOST_CONSOLE.md`

## State-sharing limits and how to run

The bridge uses `localStorage` snapshots and command messages. It works only when both pages run in the same browser profile and same origin. From this folder, run `python -m http.server 8000`, then open `http://localhost:8000/eco_arena_auction.html` and `http://localhost:8000/eco_arena_host.html`.

There is no backend or cross-device synchronization. The 19 non-active teams remain simulated, their individual Green Coin balances are not modeled, and reloading the player page starts a fresh game session. The host bridge does not add durable game saves.

## Checks performed

- Parsed the inline JavaScript in both HTML pages with Node's `vm.Script`; both passed. The first parser invocation used incorrect PowerShell escaping and failed before parsing; the corrected here-string invocation passed.
- Served the pages with `python -m http.server 8765 --bind 127.0.0.1`; both returned HTTP 200.
- In a browser, verified the player page published 20 teams and phase/readiness state to the host page after team login.
- Verified player readiness reached 20 and the host page reflected the active wave.
- Closed all three auction waves from the host page and verified each action was acknowledged by the player game.
- Rejected a physical-challenge amount of 5,001 GC, then awarded 2,400 GC through the host page and verified the player purse increased from 8,000 to 10,400 GC. The host control hides after the existing player form records the award.
- Started the crisis round from the existing player flow, ended it from the host page, and verified the host roster changed to **Finished** with the existing game scores.
- Confirmed **Restart the demo** in the host page and verified the player returned to team check-in with readiness reset to 6 of 20.
- Opened a second player tab and verified the host switched to that latest tab's fresh state and stayed connected; player sessions across tabs are not merged.
- Checked the host page at a 390px viewport; the page itself had no horizontal overflow. The roster table remains horizontally scrollable on narrow screens.
- Visually inspected the desktop host page in the browser.
- No build or automated test command was available in this folder.
