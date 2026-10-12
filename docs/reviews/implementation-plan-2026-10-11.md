# Implementation plan, 2026-10-11 (read this first after `/compact`)

*Written 2026-10-11 by the Opus coordinator on the PC, `master` at `60450f0` + this file. It joins two inputs: Astra's review (`docs/reviews/full-report-astra.md`, GPT-6 Astra via `codex exec`, xhigh, read-only, 838 lines; items cited as **A#n** = its section 7 rank) and the docs inventory (`docs/reviews/docs-inventory.md`, 141 items checked against the code; cited as **INV-nnn**). Every item below names its sources, so nothing is dropped. Where the two disagree, or a claim mattered, the coordinator checked the code itself (marked **verified**).*

**Status (updated 2026-10-12, night; `master` at `16271f6`, pushed).** For a full account of where things stand, read `HANDOFF.md`. The phases:

| Phase | State |
|---|---|
| 0 Safety and hygiene | ✅ Done (D1–D5, LABS §64) |
| 1 Data safety | ✅ Done (P1.1 journal, P1.2 render jobs, P1.3 versions, P1.4 `.csp`/`.cspz`) |
| 2 The desktop workspace | ✅ Done. The desk is the desktop's Synth tab by default (`?desk=0` forces the page); the full mixer, the command registry and bus latency are all done |
| 3 Finish what exists | ✅ Done except **P3.4c** (Pro Filter Stage C engine work: not started) |
| 4 Recording | ✅ Done except **P4.5** (loopback latency calibration needs the hardware) |
| 5 Content-aware arrangement | Partly done. P5.7 sections are done; tempo-map editing remains. P5.8 project files are done (`.cspz`); the FL package remains. P5.1–P5.6 are open (the desk's browser and Freesound tab cover part of P5.1) |
| 6 Qualification | Open: the yardstick song (HANDOFF "Next") |
| DK / PF / AL / SG tracks | DK0–DK5 ✅; PF1–PF4 ✅ (a face for every module; PF-E, the CLAP spike, waits for Windows); AL0–AL3 ✅; SG0–SG5 ✅ |
| Engine tracks | WT0–WT4 ✅, FX0–FX4 ✅, RV0–RV1 ✅ (RV2–RV4 wait for the user's ear); the inventory lanes (INV-008/011/013/015/016/035/043/044) ✅ |

*The status block below is the 2026-10-11 evening snapshot, kept as history.*

**Status (2026-10-11, evening):**
- **Phase 0 is done** and merged: D1–D5, LABS §64 latency, the docs refresh and EmptyView. The gates were 140 files and 2,513 tests passing.
- **Leftovers:**
  - `packages/core/src/export.ts` still writes SynthID into export sidecars;
  - re-render `b21-xy-sweep.wav` and `proeq-daw-sweep.wav` for the user;
  - update `~/pw/synth-mixer.mjs` and `studio-loop.mjs`.
- **The design bake-off is done.** The user chose the Sol × patch-bay hybrid. **Phase 2 builds `docs/design/workspace-spec.md`.**
- **The plugin family (PF track, added 2026-10-11, late evening).** The plugins get their own design for when they become real VSTs: one family with a tint per plugin, and one web editor everywhere (studio window now, CLAP/VST3 webview later). Stitch's set is the inspiration only (`docs/design/plugins/reference/`). **PF1 and PF2 are done:** the user chose Claude's "glass and bezel" with Sol's band strip, number entry, set/applied readout and state matrix, with the tint on the bezel only. The spec is `docs/design/plugin-spec.md`. Coverage of every surface: `docs/design/coverage.md`.
- **The "how it all works" replan is done (2026-10-11): `docs/reviews/how-it-works-2026-10-11.md`.** It supersedes `docs/synth/plans/how-it-all-fits-2026-10-02.md`.
  - **The user's decisions:**
    - a full modular routing graph;
    - an auto face plus custom glass for every module;
    - the desk replaces the desktop Synth page, while the phone keeps the old one;
    - Sol 6.1 at `high` builds the big UI lanes;
    - Q4 is answered: full graph for live monitoring.
  - **The build is the DK track** (DK0–DK5, in that doc's §4). It runs Phase 1, Phase 2, PF3–PF4 and the routing graph together.
  - **Done:** DK0, DK1 (the contracts) and DK2 (`docs/reviews/dk2-review.md`).
    - **Phase 1:** P1.1–P1.4 are done.
    - **Phase 2:** P2.1 (the session) and P2.5 (bus latency) are done. P2.2–P2.3 are built as the desk shell behind `?desk=1`.
    - **Also done:** the routing graph engine, shared live monitoring and the analysis feed.
  - **Next:** DK3 (windows, the full mixer P2.4, the plugin kit and faces PF3–PF4, factory presets).
- **The AL track (AI listening) is added (the user, 2026-10-11):** see the AL track section below and `how-it-works-2026-10-11.md` §7.13. AL0 runs in DK3.

---

## 1. How to resume (cold start)

**Read, in order:** `CLAUDE.md` → `HANDOFF.md` → this file → `docs/reviews/docs-inventory.md` (the evidence table) → `docs/reviews/full-report-astra.md` §3–§4 when doing UI or workflow work. `docs/synth/PLAN.md` is the long-range plan but its status claims are stale (see §6).

**Machine.** Ubuntu 26.04 x86_64, Ryzen 7 5800XT (16 threads), 15 GB RAM, RTX 3060 (driver 595), Windows 11 not installed yet. Repos in `~/Desktop/codex/my_project/` (`creation-studio`, `parents`, `appfactory`, `SAG-synth`); `~/creation-studio-data` and `~/pw` are symlinks there. Node 22 / npm 10 in `~/.local/bin` (`export PATH=~/.local/bin:$PATH` in every shell). Full details: `CLAUDE.md` Environment.

**Commands.** `npm run typecheck` (0.5 s), `npm test` (~70 s, 130 files), `npm run build`, `npm start` (http://127.0.0.1:5174; stop with `pkill -f "[t]sx src/index.ts"`), `npx tsx packages/cli/src/index.ts licence-audit --profile sellable`. Desktop screenshots: `node ~/pw/pc-desktop-shots.mjs <dir>` (1920×1080, every tab and Synth view, cleans up its test song).

**Workers available**: how-to guides for each headless CLI are in `docs/workers/` (`prompting-headless-codex.md`, `prompting-headless-grok.md`, `prompting-headless-antigravity.md`; shared `rules.txt`, `schemas/`, `briefs/`) (the coordinator plans, reviews, tests, merges; workers implement in their own local clone `../cs-<name>` (`docs/workers/clones.md`; Codex cannot commit there, so the coordinator commits after reading the diff) with its own `npm ci`, own server port `STUDIO_PORT=519x`, and a copy of the data folder as `STUDIO_DATA`):

| Worker | How to run | Use for | Notes |
|---|---|---|---|
| Sonnet (Claude subagent) | `Agent` tool, `model: sonnet`, full brief | Most implementation | Proven today (export, Pro Filter) |
| Codex / GPT-6 Astra | `codex exec -m gpt-6-astra -c model_reasoning_effort='"high"' -s read-only -C <repo> -o <out.md> -i <png…> < prompt.md` | Reviews, audits, second opinions; `-s workspace-write -C ../cs-x` for implementation | ChatGPT-plan usage, not API dollars. Docs: learn.chatgpt.com/docs/non-interactive-mode |
| Antigravity CLI `agy` 1.3.3 | `agy -p "<task>" --effort high --add-dir <dir> --output-format json` (`--mode plan`, `--sandbox`) | Extra implementation or research worker | Installed 2026-10-11; **user must sign in once** (`agy` in a terminal) |
| Grok Build `grok` 1.0.50 | `grok --cwd ../cs-x "<task>"` or `--worktree=<name>`; `--json-schema`, allow/deny rules | Extra worker | Installed 2026-10-11; **user must sign in once**; beta for SuperGrok/X Premium+. Its installer also made `~/.local/bin/agent` → grok (remove if unwanted) |

**Rules that bind every worker** (from `CLAUDE.md`): never spend without the user's click; measured numbers from DSP only; only the coordinator edits `packages/synth/src/schema/**`, `commands.ts`, `validate.ts`; commit after every finished step; tests never pin measured numbers; descriptor `cpu` stays in **phone-core units** (convert PC measurements with Pro EQ: `x_pc × 4.335 / proeq_pc`); no route that spends answers a GET; GPL only in separate packs/helpers; a new module parameter needs a place in `layouts.ts`; the user approves pushes and directions. **The parents repo (birthday deadline 2026-10-23) takes priority whenever the user calls it.**

---

## 2. The verified current state (2026-10-11)

**Done today on the PC.** Step 0 migration (tools, `.env`, data, MCP registered, `CLAUDE.md`/`AGENTS.md` rewritten for the PC). Export key + route merged (`df471ea`; WAV 24/48, MP3 320, stems, MIDI, bar range, tail, library samples resolved). Pro Filter Stage A merged (`23d7fa8`; Clean + Ladder, editor, Track FX row, XY recipe; LABS §63; est. 1.64 % of a phone core); **the user heard `~/Downloads/profilter-sweep.wav` and approved it**. Gates on `master`: typecheck clean, **130 files / 2,452 tests pass, 25 skipped**, build OK, sellable licence audit OK. Pushed to GitHub (`60450f0`). appfactory: the 2026-09-17 backup restored onto `main` (`d84c447`, with a repo-check locale fix); repo-check clean, 403 fast tests pass; one slow test fails on a real finding (the web-shell `BridgeServer.kt` listens without a `BuildConfig.DEBUG` gate).

**What the app is.** A strong engine (Faust WASM + TS units over SharedArrayBuffer, render-ahead Worker, bit-identical offline render), a credible command/undo core (envelopes, inverses, revisions), real instruments (Kick, Psy Bass, Acid, Lite Synth, FM, Sample Synth, Drum Kit), real effects (EQ3, comp, reverbs, delay, limiter, Vowel, Pro EQ, Pro Filter), a working playlist, piano roll, drum roll, macros/shapes/patch-bay cables, Forge, Lyria Designer, export. Inventory counts: 141 items: 28 Done, 23 Partly, 70 Not started, 1 Superseded, 19 Blocked.

**What holds it back (both sources agree).** It is a phone UI on a desktop: one view at a time, a 980 px outer shell, the mixer shows one strip, leaving the Synth tab stops the audio (A#6; screenshots in the scratchpad showed most of 1080p empty). Recording is built in the engine and unreachable from the page (Record key disabled, `TransportBar.tsx:77`; INV-051–054, INV-104). Audio clips cannot be split/slipped/faded (A#10). Several data-safety holes (below).

**Defects, verified by the coordinator in the code:**

| # | Defect | Evidence | Why it matters |
|---|---|---|---|
| D1 | **Library "by sound" search bills on typing** (debounced effect calls `api.find` → Gemini embedding) and the "index new takes" flag stays on after one click, so later searches keep indexing | `apps/web/src/pages/Library.tsx:28-40`, `packages/labs/src/index.ts:161+` | Breaks the first rule: spend without a click |
| D2 | **Create says "nothing is charged until you generate"** but "Write prompts" is a billed Gemini call | `apps/web/src/pages/Create.tsx:105,129`, `packages/prompt/src/index.ts:53` | Misleading cost text |
| D3 | **Deleting an asset never checks song references** | `packages/core/src/library.ts:144-149`, `apps/server/src/app.ts:126` | Library cleanup can silently break songs, versions, Sounds, kits, parents takes |
| D4 | **Export renders the saved server song**, not the page's latest revision (the sheet only warns) | `apps/server/src/synth.ts` export route, `parts/ExportSheet.tsx` | Delivered audio can miss recent edits |
| D5 | **Asset provenance hard-codes "SynthID (Google)" / model-generated** for every asset | `packages/core/src/library.ts:106` | Wrong provenance for uploads, packs, renders |

**Astra claims not yet verified by the coordinator** (verify when the item is picked up): pending edits can be discarded on a sync conflict (`sync.ts`, A#1); ~~bus-path latency is not compensated~~ (resolved: INV-015 compensates it, LABS §100); export renders synchronously in the API process (A#3; plausible: ~2 s per 28 s song measured today); the live path builds a reduced graph without sends/buses/master inserts (`engine/live.ts`); playlist double-click deletes (`playlistgesture.ts`); render-ahead keeps a phone-derived 200 ms floor (`host/ahead.ts`).

---

## 3. Decisions the user owns (answer before Phase 2)

| ID | Question | Recommendation | Unblocks |
|---|---|---|---|
| Q1 (A §8) | Replace FL Studio, or work beside it? | **ANSWERED 2026-10-11: beside FL Studio.** (Was: beside it first (a psytrance sound/pattern/modulation studio that hands clean stems and MIDI to FL), keeping the door open | Scope of recording, comping, plugin hosting |
| Q2 (INV-133) | Is the phone still a target? | **ANSWERED 2026-10-11: yes, later, as a light version.** Design the desktop first; keep the Lite profile concept and the "On PC" chips as the future light version's boundary (do not delete them); phone work waits until after Phase 6 | Freeze, layouts, INV-011/012/038/064/065/091, direction C |
| Q3 (INV-134) | Optional directions A–E | **ANSWERED 2026-10-11: A now (done, LABS §64), E after Phase 3.** Was: **A now** (a small measurement), **E after Phase 3** (Pro EQ as CLAP/VST3 for FL, needs Windows), **B later**, **C1 (installed PWA over LAN) only if Q2 says yes**, **D no** | INV-110/111/112/106/021 |
| Q4 (A §8) | Live monitoring: reduced graph OK while playing, or full sends/buses/master? | **ANSWERED 2026-10-11: the shared graph (option A, LABS §66)**: armed notes enter the main engine at a short render-ahead (`how-it-works-2026-10-11.md` §7.1) | Phase 4 recording |
| Q5 (A §8) | Pattern copies: which edits apply to all copies, which to one placement (fades, gain, transpose, warp)? | Placement-owned: fades, clip gain, source offset/slip; pattern-owned: notes, audio source, warp | Phase 5 clip editing schema |
| Q6 | Name the recording hardware: sound card, MIDI keyboard, buffer | User to list | Phase 4 |
| Q7 (INV-139) | Pro Filter Stage B (Comb/Formant/Phaser) timing | Phase 3 (unblocked; cheap with a worker) | INV-042 |
| Q8 (INV-135) | Pro EQ steep slopes: bands 1 and 8 only, or all bands? | All bands on the PC (the rule was phone CPU) | INV-135 |
| Q9 (INV-141) | When to install Windows 11 | Before direction E | INV-106/109 |
| Q10 (INV-140, INV-025) | Re-render and hear `b21-xy-sweep.wav` and `proeq-daw-sweep.wav`; schedule the TD-3 recording session | Re-render both in Phase 0 | Closes two "unheard" items |
| Q11 | Old: Wob ear choices (INV-137), wavetable scope (INV-136), multi-provider questions (INV-138) | Leave until after 2026-10-23 | Wob, providers |

---

## 4. The plan

Principle (Astra §7, inventory "critical path"): **finish one full piece in the app without losing work, context or confidence before adding features.** Each phase ends with typecheck, full suite, build, licence audit, a Chrome check, and (where audible) a render in `~/Downloads/` for the user.

### Phase 0: safety and hygiene (S each, start immediately on approval; one Sonnet worker + coordinator)

| Item | Sources | Done when |
|---|---|---|
| P0.1 Fix D1: "by sound" search runs only on an explicit Search click with a shown estimate; indexing is a one-shot action that resets; plain text search stays free and automatic | A#4, verified | A test proves typing never calls `/api/find` with a billable query; the index flag resets after one run |
| P0.2 Fix D2: Create states that Write prompts costs about $x (from the ledger estimate) | A#4, verified | Text and test |
| P0.3 Fix D3: `deleteAsset` refuses (409, with the list) when any song, version, Sound, kit, edit doc or parents take references the asset; UI shows where it is used | A#2, verified | Server test with a referenced asset |
| P0.4 Fix D4: export sends the page's acknowledged revision; the server refuses a stale revision (409) and the sheet offers "save, then export" | A#3, verified | Route test; sheet test |
| P0.5 Fix D5: provenance derived from the ingest operation (upload, pack, render, Lyria, recording) | A §4, INV-083, verified | Library test per source |
| P0.6 Direction A, measured: `AudioContext.baseLatency/outputLatency`, underruns, render-ahead floor on PipeWire defaults; record in LABS §64; no system changes | INV-110, PCS A, A#13 | LABS section with numbers |
| P0.7 Docs refresh (§6 list): HANDOFF phase table/agenda/env note; index.md and README for the PC; PLAN.md status rows and done table; LABS §63 approval; archive finished briefs | INV-126–129, A#5 | No stale claim from §6 remains |
| P0.8 Housekeeping: remove merged worktrees `../cs-export`, `../cs-filter` and their local branches; delete stale `EmptyView` text (INV-068); re-render Q10's two WAVs; finish the `~/pw` run (22 of 39 not run; update `synth-mixer.mjs`, `studio-loop.mjs` to the current UI) | INV-119, INV-068, INV-140, INV-115 | Clean `git worktree list`; pw results recorded |

### Phase 1: data safety (M–L; coordinator owns the store design)

| Item | Sources | Notes |
|---|---|---|
| P1.1 Durable local edit journal (IndexedDB) of unsent envelopes; replay on reload; on conflict, branch instead of discarding | A#1, INV-061 | Verify the conflict-discard claim first; write the recovery policy (A §8: tab crash, browser restart, server restart, concurrent agent edit, interrupted export) |
| P1.2 Render jobs: export in a worker/child process with job id, progress, cancel, unique folder, streamed download | A#3, A §6 | Fixes the event-loop block; keeps saves responsive |
| P1.3 Versions list and restore in the page | INV-060 | Server routes exist |
| P1.4 **Project files: `.csp` and `.cspz`** (the user's request, 2026-10-11; like FL's `.flp` and zipped loop package). **`.csp`** is pretty-printed JSON: a header (`format: "creation-studio-project"`, `formatVersion`, app version, saved time), the song (its own `schemaVersion`), the user Sounds and kits it uses (inlined so it opens elsewhere), an optional `workspace` (window layout, filled after Phase 2), and a **media manifest** (library id, sha256, title, duration, licence, provenance source) for every asset the song uses. No undo history. **`.cspz`** ("Collect and save") is a zip of the `.csp` plus the media files, read back by importing the media into the library and remapping ids. **Open:** zod and `validate.ts`, schema migration, open as a new song or replace; missing media is relinked by sha256 from the library, otherwise listed in a "Missing media" panel, never silent. **Surfaces:** server routes (download a `.csp` or `.cspz`; POST to import), CLI `studio song save <id> <file>` / `studio song open <file>`, an MCP tool, a Save and Open key on today's transport; the File menu and drag-and-drop onto the window come with the redesign (P2.2). Free: no spend anywhere | User, 2026-10-11; overlaps P5.8 (P5.8 keeps duplicate, relink UI, the FL package) | **The coordinator writes the format schema first** (`packages/synth/src/schema/project.ts`, its version and migration rules); a worker builds the routes, CLI, zip and tests in its own clone. Zip library: permissive, works in Node and the browser (e.g. `fflate`, MIT; confirm with the licence audit) |

### Phase 2: the desktop workspace (L; design chosen 2026-10-11: build `docs/design/workspace-spec.md`)

| Item | Sources |
|---|---|
| P2.1 One persistent song session: the audio engine and transport belong to the session, not the mounted view; leaving Synth for Library/Create no longer stops playback | A#6 (A §3 "central change") |
| P2.2 **Floating windows** with snap, Tile and Layouts, as `docs/design/workspace-spec.md` §2 decides (it replaces Astra's docked layout: browser left 240–264 px, status bar); remove the 980 px cap for the studio; saved layouts; workspace state in its own store, never duplicating song data | A §3 layout, INV-064 |
| P2.3 Desktop input contract and command registry: click/Ctrl/Shift selection, box select, double-click opens (never deletes), right-click menus, Esc, wheel/Shift-wheel/Ctrl-wheel; the keyboard map in A §3 (Space, Ctrl+Z/Y, Ctrl+D, Delete, Ctrl+E split, B/V/C, Alt+1–6 focus, Ctrl+Shift+P palette), editable bindings, optional FL preset | A#7 |
| P2.4 Full mixer: all strips at once, pinned master, sends/groups/sidechain visible, one device chain in signal order (merge "Lite" and "High-quality" FX into one chain view), stereo meters | A#8, INV-057, INV-066 |
| P2.5 Routing correctness before groups go live: bus-path latency compensation (verify INV-015 first) | A#8 |

**Plugin faces in Phase 2 (decided 2026-10-11).**
- Step 4's effect windows host a `PluginFrame`: the workspace window chrome around a plugin face. The face has a fixed base size, and resizing the window snaps to 100, 125, 150 or 200 %.
- Today's editors sit in the frame until PF4 lands; then the Pro EQ and Pro Filter windows show the new faces.
- The cable layer (spec §3) reads port anchors (`data-port`) from plugin faces as well as from rack panels.
- **Changed by the replan (2026-10-11):** every module gets a plugin-family face (an AutoFace from its layout map, or custom glass); macros and modulators are workspace panels with the kit's `Knob`. See `how-it-works-2026-10-11.md` §2.

### Phase 3: finish what exists (S–M each; parallel workers, can overlap Phase 2)

| Item | Sources |
|---|---|
| P3.1 Playlist lane mute and reorder | INV-046 |
| P3.2 Pack MIDI patterns into the drum roll (the reader now exists) | INV-055 |
| P3.3 Release report in the export result and sheet; WAV 16/32f and 44.1 kHz options | INV-098, INV-097 |
| P3.4 Pro Filter **Stage B+** (one module version bump): Comb, Formant (shares `vowel` via a `.lib`), Phaser; plus slope 6 dB, a Stereo/Mid/Side mode port, and a vowel-pair A→B morph (WOW2-style, reuses the Vowel tables). **UI (changed 2026-10-11):** the DSP can start any time, but its controls go into the new Pro Filter face (PF4), not into today's `ProFilterEditor`; the bake-off faces already draw the target state. Measure the total against < 3.5 % phone-equivalent (extras estimated at 0.6–0.8 % headroom, unverified) | INV-042, INV-019, Q7; gap analysis 2026-10-11 (below) |
| P3.4c Pro Filter **Stage C**. **Engine and patch bay** (benefits every module, independent of the redesign): (1) a note-triggered ADSR/decay modulator in `modulators.ts` (note retrigger, accent → depth), (2) Envelope Follower upgrades: a detector band and a transient trigger mode that retriggers LFOs and shapes, (3) one-click recipes like Connect XY ("Kick ducks the filter", "Acid squelch", "Talk"). **DSP, measured together:** (4) drive `style` (3–4 rational curves) and pre/post, (6) a "Keep lows" LR4 crossover port. **Either stage:** (8) a spectrum behind the curve (reuse the Pro EQ analyser path) | Gap analysis 2026-10-11 |
| P3.5 FM panel ghost curves | INV-034 |
| P3.6 Transport CPU readout from real telemetry (render time vs audio time, buffer depth, underruns), clearly separate from the descriptor budget | A#13, INV-020 |
| P3.7 Duck "Reduction" readout | INV-066 |

**Pro Filter gap analysis (2026-10-11), against Polyverse Filterverse, FabFilter Volcano 3, Soundtoys FilterFreak 1/2, Cableguys FilterShaper XL / Core 3 and Sugar Bytes WOW 2.**
- **Where the gaps are.** The filter core (LP/HP/BP/Notch/Peak, bounded resonance, spread, click-free switching) matches those plugins. The gaps are in modulation (note envelopes, transient triggers, step/drawn shapes), drive character, slopes and M/S, a low-keep crossover, and visual feedback.
- **Wait for the Phase 2 redesign (P2.2/P2.4), so the UI is built once:**
  - a modulation panel with on-knob modulation rings;
  - a step grid and drawable shape editor docked in the filter window;
  - a dual-filter routing view with parallel chains. Parallel needs a schema decision, owned by the coordinator. Never double the filter inside one module: CPU.
  - the size of the spectrum/scope panel.
- **Later or low priority:** audio-rate cutoff FM; oversampling (part of the Eco/HQ decision); key tracking on bus inserts (check what the `note` pitch source means on a bus first).
- **Licences:** write the DSP from published methods (Zavalishin TPT/ZDF, RBJ biquads, Linkwitz-Riley). No Surge XT or Vital code (GPL-3).
- **Unverified:** the Filterverse type count; FilterShaper naming; WOW2 sidechain; all CPU estimates.

### Phase 4: recording (L; after Q4, Q6 and P0.6)

| Item | Sources |
|---|---|
| P4.1 Web MIDI input (device picker, permission), MIDI learn | INV-104 |
| P4.2 Keys strip and note recording into the edited block; count-in, metronome | INV-052 |
| P4.3 Finger drumming, note repeat, tap tempo on pads | INV-053, INV-054 |
| P4.4 Modulation recorder page: record a control ride → shape + automation pattern + block + cable in one envelope; touch takeover | INV-051, INV-005, A §2 |
| P4.5 Loopback latency calibration (`calibrationMs` exists, unused) | INV-010 |
| P4.6 Enable the Record key | A#11 |

### Phase 5: content-aware arrangement (L)

| Item | Sources |
|---|---|
| P5.1 Unified browser (project media, samples/packs, Sounds/kits, instruments/FX, generated takes) with measured BPM/key/level/confidence, filename claims labelled separately, licence | A#9, A §4 |
| P5.2 One insertion service ("send to playlist" at the edit cursor from Library, Create, Forge, Edit, packs), one envelope = one undo, generalising the Lyria Designer helper | A §4 |
| P5.3 Preview modes: Original / In song (bar-synced on the session clock) / Fit preview, level-matched, on a monitor path | A §4 |
| P5.4 Audio clip editing: split, slip, trim, clip gain, editable fades, crossfades (schema by the coordinator, per Q5) | A#10 |
| P5.5 Typed drag and drop (asset→playlist, one-shot→pad, Sound→track, effect→chain, shape→parameter) | A §3 |
| P5.6 Analysis suggestions, always explicit and reversible (half/double tempo, transpose to root, level match) | A §4 |
| P5.7 Sections row and tempo-map editing | INV-047, INV-009 |
| P5.8 Project manager: open/duplicate/collect/relink, missing-media preflight, portable package (stems + MIDI + tempo + key + report for FL) | A#12, INV-099 |

### Phase 6: qualification (M) — the acceptance gate (A §7)

One representative psytrance project: full arrangement (Kick, tempo-locked Psy Bass, Acid melody, drums, audio texture, returns, a group); browse while it plays; split/slip/fade/duplicate/make unique; record a MIDI phrase and a macro ride; recover from a server stop and a forced conflict without loss; reopen with all media; export the exact revision with stems and tails; import into FL Studio (needs Windows, Q9) and check timing and levels; a long-session load test. This closes the yardstick (INV-096). **No new major feature until it passes.**

### Later (ordered; each needs the user's go)

1. Direction E, **rewritten 2026-10-11 for the plugin family:**
   - **DSP:** Faust's C++ output.
   - **UI:** the same editor bundle as the studio (`packages/plugin-ui`, PF3) in a webview.
   - **Order:** a **Linux spike** first, after PF4 and during Phase 3: Pro EQ as a CLAP with a webview editor, loaded in a Linux host. Then VST3, Windows and FL Studio (INV-106; PCS E; A#20). Needs a native Faust install.
   - **Licence check of the wrapper stack before the spike (unverified):**
     - clap-wrapper (MIT?) and choc's WebView (ISC?);
     - the VST3 SDK (reported MIT since 2025);
     - iPlug2 as an alternative (zlib-style?);
     - avoid JUCE (AGPL or commercial).
2. Pitch-preserving warp (signalsmith-stretch, MIT) (INV-008, A#15).
3. Audio recording, punch, take lanes and comping (A#16–17).
4. Freeze/consolidate with dependency-aware invalidation (INV-011, A#18).
5. ~~Patch view~~ **Moved into DK4 (replan 2026-10-11):** the Routing view, custom SVG (`how-it-works-2026-10-11.md`).
6. Analysis views, then optional 3D (A §5). **The spectrum history (spec §4) moved into DK5; the rest stays here:** layered patch view, spectrum history, stereo-field history, modulation trajectory, performance surface. three.js / @react-three/fiber / drei (MIT), postprocessing (zlib); lazy-loaded, < 2 ms main thread per frame, flat fallback.
7. Direction B Electron shell (INV-111); direction C1 installed PWA over LAN if Q2 = yes (INV-112).
8. Wob steps 3–6: now the **Wob track** below; Sing page (INV-056); harmony lane and pattern players (INV-072); PC analysis service with the RTX 3060 (INV-073); multi-provider music (INV-083, after Q11).

---

### Wob track: growl and wobble bass (added 2026-10-11; research `docs/synth/research/wob-growl-research-2026-10-11.md`)

The Wob plan approved on 2026-10-02 (`docs/future/wob-synth-draft.md`) stands. Steps 1–2 are done (Vowel, syllable generator). The research adds what the chain needs beyond a wavetable oscillator: distortion, OTT, a note envelope, resampling, and licence-safe content.

| When | Item | Worker (own clone) | Depends on |
|---|---|---|---|
| Now to 10-23 | Decisions only: INV-136 (wavetable importer only, or an editor too) and INV-137 (bass or tenor table, start letter, glide); hear the research's word paths on the existing Vowel | User + coordinator | — |
| Phase 3 (with P3.4/P3.4c) | W-a: LFO `sync` gains 1/32 and 1/1; check that `sync` can take a cable | Sonnet or Sol `high` (`../cs-mod`) | Coordinator if the schema changes |
| Phase 3 | W-b: the "Talk" recipe (a syllable shape plus cables to Vowel, or to the Pro Filter Formant/morph pair) | Same worker as P3.4c recipes | P3.4 Stage B+ |
| After 10-23, beside Phase 2 | W3: Wob v0 (sub, growl, built-in vowel filter sharing the Formant `.lib`, mid layer, fixed crossover, mono legato, contract tests); un-cablable ports flag (INV-017) | Sol 6.1 `xhigh` (`../cs-wob`); coordinator writes the flag and schema first | Stage B+ `.lib` |
| After W3 | W4: FM growl (two operators, whole-number ratios, locked to the sub); a 12–24 st pitch "zap" envelope | Sol (`../cs-wob`) | W3 |
| After W3, parallel | W6a: **Grind** distortion insert (soft, hard, fold, bitcrush, rectify, pre/post tone, 2× oversampled; shares code with Acid) | Second Sol or Sonnet (`../cs-grind`) | — |
| After W6a | W6b: **OTT**: 3-band LR4 up/down compressor, written by us (not Faust `compressors.lib`, GPL), as Squash inside the Wob and as a bus insert; shares the Stage C crossover | Sol | Stage C crossover |
| After the Phase 2 redesign | W5: `Note.syllable`, a per-voice source, letters in the roll; the mouth pad; the Wob Sound with Growl, Bite, Mouth macros | Coordinator (schema first), then Grok 4.7 interactive or Sonnet (UI) | P2.2 windows |
| After the redesign (PC) | W7: wavetable oscillator (mip-mapped 2048-sample frames, position, warp bend/sync/FM, unison on the mid layer only) and its editor per INV-136 | Sol `xhigh` | INV-136 |
| With W7 | W8: content. A table generator script (additive, formant, FM, PWM, folded: our licence), AKWF-derived tables (CC0, credited), a Serum `clm` importer for the user's own tables (licence "user-owned"), 6–10 growl Sounds (wow/yay/yow/wew, riddim square, FM growl) | Gemini 3.8 Flash (`../cs-tables`, script and importer); Sounds tuned with the user | W7 |
| After W7 | W9: resample: "bounce selection to sample", then slice into the Sample Synth | Sonnet or Sol | P1.2 render jobs |

- **Plugin faces:** Grind (W6a) and Squash/OTT (W6b) get faces from the plugin family (PF5); the Wob gets an instrument face. Stitch's Super Distortion and multiband compressor drawings map straight onto them (T23).
- **Never ship:** Vital factory content (redistribution prohibited), Surge third-party tables (GPL or unclear), Galbanum (commercial), or "free" packs without an open licence. These are user imports only.
- **Reviews:** Astra at `high`, read-only, on each merged Wob step (the user's choice, 2026-10-11).
- **Ear gate:** every step ends with a render in `~/Downloads/` that the user approves.

### L track: a local LLM (added 2026-10-11)

Qwen3.5-9B IQ4_NL on llama.cpp, from `~/Desktop/codex/my_project/ai-llm/`, as a free local helper. The steps are:
- L1: the provider;
- L2: the copilot (plain words → commands);
- L3: photo → Sound;
- L4: Lyria prompt drafting;
- L5: preset drafts.

Details and rules are in `how-it-works-2026-10-11.md` §7.12. L1 starts after DK2.

### AL track: AI listening (added 2026-10-11)

Ears for Claude and the local model (the user's idea): measured pitch, spectrum, timing, loudness, structure and fingerprints, turned into one report, `listen.report/v1`, that an AI can reason about, from files, renders and the microphone. The steps are:
- AL0: the report from what we already measure, with `studio listen` and MCP `listen_take` (in DK3);
- AL1: `packages/listen`, with A/B diffs;
- AL2: fingerprints;
- AL3: live ears;
- AL4: the uv helper;
- AL5: stems;
- AL6: a local model that hears;
- FT0–FT2: baselines, then Unsloth fine-tunes of a 4B model, and only if they beat the untrained 9B.

Details and rules are in `how-it-works-2026-10-11.md` §7.13; the research, with verified licences, is in `docs/synth/research/ai-listening-2026-10-11.md`.

### PF track: the plugin family (added 2026-10-11; runs beside Phase 2)

**The user's decisions:**
- A 2-way bake-off, Sol vs Claude.
- One family: a shared chassis, kit and display, with a tint per plugin.
- **One web editor everywhere:** the studio window now, a CLAP/VST3 webview later.
- The bake-off runs beside Phase 2 steps 1–3, so each editor is built once.
- Drop the Stitch "Aurelia" name; Stitch is inspiration only.

| Item | What | Who | Depends on |
|---|---|---|---|
| PF0 (done) | Reference (`docs/design/plugins/reference/`) and brief (`docs/design/plugins/brief.md`) | Coordinator | — (done) |
| PF1 | The bake-off: `docs/design/plugins/{sol,claude}/` (Pro EQ, Pro Filter in its Stage B+/C target state, kit sheet); one fix pass for runtime errors only; `comparison.md`; blind A/B for the user | Sol 6.1 `xhigh` (`../cs-plug-sol`) and the coordinator | PF0 |
| PF2 | `docs/design/plugin-spec.md` from the user's pick or hybrid; also the gaps listed in `docs/design/coverage.md` (instrument face, macro and modulator panels) | Coordinator, with the user | PF1 |
| PF3 | **Editor architecture.** New `packages/plugin-ui/`: `bridge.ts` (`ParamBridge`: `spec`, `get`/`set`, `begin`/`end` around a gesture (one undo in the studio, a host automation gesture in a VST), `subscribe` with set and live values, `analysis` (T22), presets and A/B, `scale`); `kit/` (knob, segments, latch, number entry, meter, preset strip, glass); scoped CSS under a `.pf` root. The curve maths moves from `apps/web/src/pages/Synth/proeq/` and `profilter/` (`model.ts`, `response.ts`, `geometry.ts`) into the package; the old editors import it. Studio adapter `apps/web/src/pages/Synth/pluginbridge.ts` over `insertParamsCommand` (`fx.ts`), `liveParam`/`setTouched` (`audio.ts`), `useAppliedValues` (`applied.ts`) and `useModules` facts. A VST adapter as an interface and a mock only. A shared contract test for both adapters; a boundary test (nothing in `packages/plugin-ui` imports `apps/web` or a store) | Coordinator writes the bridge and its tests; a worker builds the kit | PF2 |
| PF4 | Pro EQ and Pro Filter faces in the package, mounted in Phase 2 step 4's `PluginFrame`. Stage B+/C controls appear as their DSP lands (P3.4, P3.4c) | Worker in a clone (Sol `high` or Sonnet) | PF3, Phase 2 step 4 |
| PF5 | Grind and Squash faces; the Wob instrument face | With W6a, W6b and W3 | PF4 |
| PF-E | Direction E spike (Later #1) | Coordinator + worker | PF4 (in DK3); scheduled after DK5, per `how-it-works-2026-10-11.md` §4 |

**Rule (new):** a module parameter name is also its plugin parameter ID, which hosts use for automation. Once a plugin ships it is never renamed; changes go through descriptor versioning (E19).

## 5. How to run each phase (coordination)

- **File ownership per worker** is set in each brief; two workers never share a file. Schema/commands/validate changes (P1.1 journal format, P5.4 clip fields, P5.8 package) are written by the coordinator first, then the worker builds on them.
- **Briefs** follow the pattern used today: what to read, the exact deliverable, the rules list, gates, a demo path in `~/Downloads/`, a short final report. Sonnet worked well; try `agy` and `grok` first on Phase 0/3 items with a narrow scope and a read-only trial, compare quality before trusting them with Phase 2.
- **Reviews**: the coordinator reads every diff; for big phases (2, 5) also run Astra read-only on the merged diff (`codex exec … review` or a prompt).
- **Pushes** only with the user's word; check outgoing commits for secrets first.

## 6. Stale docs to fix in P0.7 (from the inventory §1, condensed)

`HANDOFF.md` (phase 9 row, "Next, in order", agenda, environment note, `/storage` paths, "until B21"); `LABS.md` §63 (add the approval); `CLAUDE.md` (LABS range §18–§63, workers now Sonnet/Codex/agy/grok); `AGENTS.md` line ~40 (`/storage` path); `index.md` (phone-first, "next" items done, 61 → 63 sections, Eco/HQ still open, test count with date); `README.md` line 3; `docs/synth/PLAN.md` (Windows+WSL2 row, Pro EQ "pending", R11/R12/B10 automation superseded by shapes, B11 xyflow undecided, done table to 2026-10-11, dependency row, `export.json/zip` not built); `codex-b21-filter-export.md` (status header; real route `/api/songs/:id/export`); finished briefs and prompts to `docs/archive/` (`codex-implementation.md`, `sonnet-implementation-prompt.md`, `parallel-work.md`, `handoff/pre-init.md`); `pc-start-prompt.md` (status per step); `codex-coldstart-2026-10-02.md`; `future/wob-synth-draft.md`, `future/notes-for-future.md`, `future/future-upgrades-emergent-insights.md` (status columns); `acid-synth-design.md` (header: built, TD-3 tuning left); `parametric-eq-SOT.md` / `eq-completion-refinements.md` (decisions taken); `design/HANDOFF.md`; `research/research-engine-stack.md` ("superseded by LABS §18").

## 7. Outside the studio (priority when the user calls)

- **parents** (deadline **2026-10-23**): the phone commit `4f9016d` is not on GitHub; `book/feasibility-2026-10-04.md` is absent on the PC; check what the phone pushed since (it pushed to appfactory today).
- **appfactory**: fix the web-shell `BridgeServer` debug gate (the one failing slow test); `.gitignore` lacks `.venv` (the venv lives in `~/.local/share/appfactory-venv`); deps: JDK 17/21, Android SDK 36 in `~/Android/Sdk`, pytest/pyyaml/cryptography.
- **Backups**: the studio-data and SAG-synth backup pass never finished (`~/projects/parents/scripts/backup-private.sh` on the phone; adapt paths for the PC).

## 8. First moves (updated 2026-10-12)

DK0–DK5 are done; so are Phases 0–4, apart from P3.4c and P4.5. The ordered next list lives in `HANDOFF.md` "Next": the user's ear, 20 Copilot queries, the CPU optimisation lanes, Chrome checks, then the yardstick (Phase 6). The separation-of-concerns pass (the boundaries test and the session facade) is planned in `docs/workers/briefs/soc-plan.md`.
