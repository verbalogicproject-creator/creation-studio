# Separation of concerns: the plan and the lane briefs (2026-10-12)

*Written by the coordinator after a read-only audit of about 68.6k lines of source. Stages 2a–2c are done on `master`. Stages 2d–2h are briefs for Sol `medium` lanes. **The user has paused new workers**, so none of them starts until the user lifts the pause.*

## Why

The rule "the song is the bus; the connections table is the patch bay" governs the song. It also has to govern the code: a module is reached through its jacks (the package name and its `exports`), never by a cable soldered onto its circuit board (a relative path into another package's `src/`). Before 2026-10-12 nothing enforced this:
- three packages imported a file inside `apps/server`;
- the apps reached into package internals;
- nine desk files called the engine's `audio.ts` behind the session's back.

## The gate: `test/boundaries.test.ts` (2a, done)

It is a pure vitest scan of every non-test import under `packages/*/src` and `apps/*/src`, with no new dependency.

| Rule | State |
|---|---|
| A package never imports an app | **0**; hard rule, no allow-list |
| Cross-unit relative imports go through the package name | **4** allowed (was 32) |
| Desk files reach `pages/Synth/audio.ts` and `sync.ts` only through `session.ts` | **9** allowed |
| glassbox and director import only node built-ins (and React for the director's hook) | **0**; hard rule |
| Every workspace package imported by name is declared in `package.json` | **0** (was 3) |
| No loops between units | **5** allowed: analysis↔core, analysis↔edit, analysis↔synth, core↔edit, core↔synth (one root: see 2h) |

**It is a ratchet.** A new violation fails the test. So does an allowed one that no longer exists, so fixing one means deleting its line. The lists only shrink.

## Done on `master`

- **2b: the bridge contract moved out of the server.** `apps/server/src/bridge-verbs.ts` → `packages/synth/src/bridge-verbs.ts`, exported as `@creation-studio/synth/bridge`. It is pure zod plus synth's `Command`, so Node and the browser both import it. This removed every package→app import (cli, mcp) and every web→server import.
- **2c: exports and deep imports.**
  - New subpath exports:
    - `synth/graph` and `synth/surface/{evidence,findings,overlay,retrieve,schema}`;
    - `analysis/live/identify` and `analysis/fingerprint/landmarks-core`;
    - `prompt/designer`, `prompt/render`, `core/models`, `synth-dsp/vowel-tables`.
  - The server, desk, ears and designer imports now use them.
  - The "in a worktree the package name resolves to the main checkout" reason for relative imports is gone, because workers use full clones.
  - Declared: `synth` → `synth-dsp`, `analysis` → `synth`, `apps/web` → `prompt` and `glassbox`, `apps/server` → `glassbox`.

## Lane briefs (each lane: own clone, focused tests, typecheck, build; the coordinator runs the full suite)

### 2d. The session facade (Sol medium; owns `apps/web/src/pages/Synth/session.ts` and the 9 desk files)

- **Goal:** desk windows reach the engine only through `session`. The boundaries test's `DESK_ENGINE_ALLOWED` goes to `[]`.
- **What `session` gains:**
  - live parameters: `liveParam`, `setTouched`;
  - notes and arming: `pressNote`, `releaseNote`, `syncArm`;
  - meters and spectrum subscriptions;
  - the analysis source for the Ears and History.
- **Move these files onto it:**
  - `desk/performance/controller.ts` (18 symbols) and `performance/MidiSection.tsx`;
  - `windows/mixer.tsx`, `sag/strip.ts`, `sag/live.ts`, `mixer/meters.ts`;
  - `history/feed.ts`, `ears/controller.ts`, `ears/EarsBody.tsx`.
- **Facade style:** thin re-exports and small functions, with no behaviour change.
- **Then (optional, same lane):** count the 28 desk importers of `pages/Synth/store.ts` and add a ratchet rule for them.
- **Acceptance:** typecheck, build, the desk suites, `session.test.ts`; the boundaries test with the list emptied.

### 2e. Split `apps/web/src/pages/Synth/audio.ts` (Sol medium; after 2d)

- **The split:** 923 lines and 56 exports become `audio/engine.ts` (lifecycle), `audio/transport.ts`, `audio/live.ts` (input, arming, notes) and `audio/meters.ts` (meters, spectrum, taps).
- **Compatibility:** `audio.ts` stays as a re-export barrel for one release, so the page keeps working.
- **Acceptance:** no behaviour change; page and desk suites green; the bundle size is about the same.

### 2f. Split `apps/server/src/app.ts` (Sol medium)

- **The split:** move its inline routes into `assets.ts`, `edits.ts`, `labs.ts` and `prompt.ts`, each exporting `xRoutes()` like the existing routers. `app.ts` keeps only the middleware (auth, the Origin guard), WebSocket setup, static serving and mounting.
- **Acceptance:** the server suite unchanged and green, and the Origin-guard tests green. No route changes method (no spending GET).

### 2g. Duplicates (Sol medium; can split in two)

- **Web copies of engine helpers:** delete them and import from synth: `paramValue` (`Synth/params.ts`), `macrosOf` (`Synth/macros.ts`), `isReturnOrMaster` (`Synth/bay.ts`).
- **Widgets:** move Knob, Meter, `curvePath` and `wavePath` onto the plugin-ui kit, one by one with snapshot or behaviour tests.
- **Shared helpers:** keep one `fft` (`analysis/src/dsp.ts` vs `synth/engine/wt.ts`; synth keeps its own if analysis would create a loop) and one `toMidi`.
- **Desk loops:** `sag ↔ glassbox/ears/cables`, `routing ↔ mixer ↔ windows`. Move the shared types into `desk/types.ts`, and wire windows through `registry.ts`.
- **Later and largest:** one tool description for the cli and mcp mirrored `*-tools.ts`, with two thin adapters.

### 2h. Invert the core loops (coordinator design first, then a lane)

`packages/core/src/library.ts` imports synth's `sampleAssets` and the `Song` type, so it can refuse to delete an asset a song uses (D3). It also imports analysis's `fingerprintAsset`, to fingerprint new audio. Core sits under both packages, so these imports close every loop in the cycle list. `synth/node/projectio.ts` → `edit/src/process.ts` closes the rest.

- **The design:** core exposes two jacks, `registerAssetReferenceScanner(fn)` and `onAudioIngest(fn)`. The server, CLI and MCP entry points patch them in at start.
- **It must fail closed:** with no scanner registered, deleting an asset is refused (never silently allowed). With no ingest hook, the asset is marked `fingerprint: pending`, so `--all` picks it up.
- **Acceptance:**
  - a test per entry point that the jacks are patched;
  - the D3 deletion tests pass unchanged;
  - `CYCLES_ALLOWED` and the last four `CROSS_ALLOWED` lines are emptied.

## Not planned yet

- Splitting `RollView.tsx` (949 lines) and `PlaylistView.tsx` (863).
- Subfolders for the flat 94-file `pages/Synth/`.

Both touch the phone page, which waits for the light version (Q2).
