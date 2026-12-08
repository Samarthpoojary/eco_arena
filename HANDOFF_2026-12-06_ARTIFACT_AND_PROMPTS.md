# Handoff — 2026-12-06 (artifact and prompt work)
Status: IN PROGRESS · Rename/renumber to match the project's stage scheme when merging.
Related: [SOURCE_OF_TRUTH](../SOURCE_OF_TRUTH.md) · [PROGRESS](../PROGRESS.md)

## Objective
Produce a visual/rules reference for the map-first isometric ECO ARENA town-builder under the latest organizer rules, and refine the Claude Code prompts for the Phaser AE and legacy projects.

## What changed
- Built a single-file canvas reference page (https://claude.ai/artifact/WDWrKMec1AYQ2rp2qfp3wm), revised three times: five-land version, richer art version, then the current shared-land + mystery-box version.
- Reviewed and refined several Claude Code prompts (continue in place, baseline first, art reference handling, seeded buildings, reclaim kept, extra tests).
- **No project files were created, edited or deleted.** The Phaser AE project, legacy project and `rfrns` folder were not accessed.

## Files touched
Only the hosted artifact source (`eco-arena-iso.html`, ~20 KB, in the chat's output folder) and these handoff documents.

## Decisions
Shared Common Township Land; boxes differ; Cancel & Reclaim kept; seed only validated house tiers; GC-only building costs; all numbers labelled provisional. Details in SOURCE_OF_TRUTH §1–3.

## Verification
- Commands run: none. Builds: none. Tests: none.
- Artifact file write succeeded (`wc -c` reported 19855 bytes) and the publish call succeeded. That is not a functional or visual check.
- Visual inspection of the current artifact: **not performed**. Visual review stays IN PROGRESS.

## Remaining work
Port the drawing ideas and rules into the Phaser AE game (or another framework); configuration file for 20 boxes; tests; baseline and final build results; real visual review at desktop landscape size; organizer answers (SOURCE_OF_TRUTH §4).

## Instructions for the next agent
1. Read the project's `AGENTS.md`/`CLAUDE.md`, then this folder's docs. Do not trust summaries; inspect code.
2. Treat the legacy ECO-ARENA folder, `rfrns` files and the artifact as read-only references.
3. Do not recreate the Phaser project or switch frameworks without the user's decision. The rules above are framework-independent.
4. Run existing build/tests first and record exact commands and results.
5. Update in order: this stage note, SOURCE_OF_TRUTH, then PROGRESS.

## Single best next action
Open the Phaser project, run its documented build and tests, and record the baseline.
