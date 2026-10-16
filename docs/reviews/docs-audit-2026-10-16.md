# Docs audit, 2026-10-16

*Master at `5039ecb` (Wave 2 merged locally, not pushed; last push `6fe214f`). Read-only inventory by the docs worker (Sonnet), before any edit. Each claim was checked in git or the code; "unverified" marks what I could not check (no tests, builds, browser or network were run).*

## Facts checked in the code (the numbers the docs should carry)

| Fact | Checked how | Value today |
|---|---|---|
| Window types | `apps/web/src/desk/registry.ts` `WINDOWS` | 32 entries, 31 reachable from the menus (`sing` is hidden). Docs say 28 |
| Factory Sounds | `apps/web/public/sounds/index.json` | 188 (Wavetable 41, Psy FX 40, FM 30, Lite Synth 24, Perc 16, Acid 13, Psy Bass 12, Kick 4, Drum Kit 4, Sample Synth 4). README says 173 and "30 for the Wavetable" |
| AKWF tables | `apps/web/public/wavetables/index.json` | 46 (README says 46 free AKWF tables; the built-in count of 41 is unverified) |
| Findings in the surface graph | `packages/synth/src/node/surface/findings.json` | 83: 73 admitted, 8 candidates, 2 rejected (HANDOFF is right) |
| Cue presets | `presets/*.yaml` | 27 in 5 packs (README is right) |
| LABS sections | `## N.` headings | §1 to §126, none missing, no broken `§N` reference |
| Server routes new since Wave 1 | `apps/server/src/app.ts` | `/api/conform` (POST only: `/` and `/measure`), `/api/templates` (GET list, POST save), plus `/api/oracle`, `/api/gpu`, `/api/canvas`, `/api/midi`, `/api/groove` |
| Packages | `ls packages` | `gpu` and `faust-compiler` exist and are missing from CLAUDE.md Layout and the architecture diagram |
| Swap | `../setup-swap.sh` exists; CLAUDE.md Environment says swap since 2026-10-13 | `docs/workers/clones.md` still says "no swap" |

## Per document

### Root

| Doc | Stale, wrong or missing |
|---|---|
| `HANDOFF.md` | Dated 2026-10-14. "Next" item 0 says Wave 2 is *now*; it is merged locally (not pushed) with a Grok review. Nothing on L2, the hum, ranges, `place_audio`, templates, refusal counts, the Psy Bass VST state, the Windows 11 VM, the three new `~/pw` checks. "28 window types". "Unverified" lacks Wave 2's browser and real-mic checks. The open decision (sustained notes across a cut) and the Wave 2b deferrals are not recorded. Items 3 and 4 still list Oracle web part B and G09 as future (B is merged; G09 is Wave 2 lane B) |
| `index.md` | "Where it stands (2026-10-12)"; "LABS 101 findings ... §18–§102"; "28 window types"; "157 factory Sounds"; "about 4,000 tests ... 2026-10-12" (not re-measured here: unverified); the "Next" list is the 2026-10-12 one; file map lacks the Wave plans, `docs/reviews/`, `plugin-ui` VST build, `packages/gpu`, `packages/faust-compiler`, `docs/design/plugin-webview-protocol.md`. §5 "Known open problems" mixes phone-era items with current ones (not rewritten; the phone-only items are marked) |
| `README.md` | "28 window types"; "173 factory Sounds"; "30 for the Wavetable"; nothing on ranges, audio drops, hum, templates; "armed tracks ... about 20 ms" (PC floor is 10 ms since L2, LABS §126); the Development block lacks the Wave 2 browser checks; CLI/MCP lists were checked against `packages/cli` and `packages/mcp` tool names (MCP tools list is complete as far as I compared; unverified for flags) |
| `CLAUDE.md` | Layout lacks `gpu`, `faust-compiler`, `apps/server` routes (`oracle`, `conform`, `templates`, `canvas`, `gpu`, `stems`, `groove`, `midi`), `plugin-ui/vst/`, `src/vst/`, `desk/editors/bake.ts`, `desk/performance/voice*.ts`, `pages/Synth/templates.ts`; LABS list stops at §102; Read-these table lacks the Wave plans, the protocol doc, `docs/reviews/`; Environment lacks the Wine FL setup and the Windows 11 VM. Updated last |
| `AGENTS.md` | "Current work for Codex" is the old Pro EQ task (done long ago); the current plan link is `how-it-all-fits-2026-10-02.md` (superseded by HANDOFF and the Wave 2 plan); "Codex ... `daemon_auto_start`" note unverified |
| `LABS.md` | Findings history; not edited. §1 to §126 present, no broken cross-reference, no own index to extend (the section lists live in CLAUDE.md and index.md) |
| `architecture.mmd` (+ `.svg`, `.png`) | Missing: `/api/conform`, `/api/templates`, `/api/oracle`, `/api/gpu` (broker, stems, groove), `/api/canvas`, `/api/midi`, `packages/gpu`, `packages/faust-compiler`, the hum capture path (mic worklet on the engine's AudioContext into the MIDI recorder), the plugin-ui `build:vst` and the webview protocol to the separate `psy-bass` repo; "28 window types" |
| `improvements-gaps.md` | A dated review of `764e5b5` (2026-10-14). Left as history. Its G01 to G03 and G12 are done (HANDOFF says so); no edit |
| `design-prompt*.md` | Historic design prompts; not checked line by line, left |

### `docs/`

| Doc or family | Finding |
|---|---|
| `synth/PLAN.md` | "Done" lists stop at 2026-10-12; no pointer to HANDOFF for the current state beyond the top; the Wave plans are not indexed. Context paragraph says `~/projects/creation-studio` (the repo is in `~/Desktop/codex/my_project/`) |
| `synth/plans/` | No index. Four plans exist (`how-it-all-fits-2026-10-02`, `wavetable-psyfx-2026-10-12`, `oracle-2026-10-13`, `daw-wave1-2026-10-14`, `daw-wave2-2026-10-15`); the Wave 2 plan has no "outcome" section |
| `workers/prompting-headless-grok.md` | Run log stops at 2026-10-13; no row for the trust wave review (2026-10-14), the Wave 1 review, or the Wave 2 review (2026-10-16) |
| `workers/prompting-headless-codex.md` | Run log stops at 2026-10-12; no rows for Oracle, DAW Wave 1 and Wave 2 lanes (commits exist; durations and tokens are not recorded, so unverified) |
| `workers/prompting-headless-antigravity.md` | Two rows, no new runs I can find |
| `workers/clones.md` | "no swap" is stale (zram 7.8 GB plus a 16 GB swapfile since 2026-10-13) |
| `co-planner/design-rules.md`, `taste.md` | R1 to R7 and the Wave 2 planning notes are current. Nothing on the Wave 2 usage yet (the user has not used it for real: not invented) |
| `glassbox/*` | Method docs; the harness gained a gesture counter (`~/pw/lib/glassbox.mjs`: `gesture`, `click`, `press`, `gestures`, `resetGestures`); not mentioned in `contracts.md` or `workflow.md` |
| `design/plugin-webview-protocol.md` | Written 2026-10-15; the studio side is done (`createWebviewBridge`, `build:vst`), and the Wine/WebView2 result of 2026-10-16 is missing |
| `design/*` (spec, workspace-spec, coverage, bakeoff) | Not checked line by line; the workspace spec may lack `selection.range` and `keymap` (unverified) |
| `reviews/` | Historic reviews and reports, each dated; left. `docs-inventory.md` is the 2026-10-11 inventory (history). New in this pass: this file |
| `future/future-upgrades-emergent-insights.md` | T33 to T35 are logged; T35 cites `packages/synth/src/node/conform.ts` (exists) |
| `archive/`, `handoff/`, `prompting/`, `brand/`, `chromium-SAG-browser-research.md` | Archive and vendor guides; the Chromium note repeats "no swap" (a dated research note, left) |

## Left on purpose

- LABS findings (history), dated reviews and reports, `improvements-gaps.md`, the vendor prompting guides.
- Anything in `docs/design/**` I could not check against code without a build.

## Possible code issues noticed (not fixed)

- None new beyond the Grok Wave 2 review (`docs/reviews/grok-wave2-2026-10-16.md`): its deferred items are recorded in HANDOFF.
