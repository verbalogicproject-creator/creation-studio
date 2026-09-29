# SAG-synth tooling: what to port into Creation Studio

Researched 2026-09-29, read-only. Source: `~/projects/SAG-synth` (branch `phone-snapshot-2026-09-27`). Synth parts (AHDSR, duck, scheduler, psy patterns, piano roll) are in `research-sag-synth.md` and are not repeated here.

## Verdict

1. The "total access to the frontend" feature is real but small (about 300 lines): a dev-only command bridge plus an audio observation log, wrapped by a 200-line MCP server. **Adapt the idea, not the code.** Our command envelope, Hono server (which already has WebSocket support) and MCP server make a better, safer version cheap (M).
2. There is no real in-app dev console. `DebugApp` is a throwaway wall of controls that its own header says will be deleted. The valuable parts are its telemetry ideas (sticky rejections, peak hold, pump stats, "ignored control" notes). We should build a small engine-telemetry panel of our own.
3. The best parts are testing and identity discipline: a frozen-list contract test, per-suffix test projects, audio assertion helpers, a generated control-surface manifest with stable control ids, and dead-control/geometry sweeps. Adopt those in small pieces. Skip the byte-exact journal, the Tone-specific code and the ngf doc format.

## What the "frontend access" feature actually is

- **Transport.** `scripts/sag-command-plugin.mjs` is a Vite dev plugin. `POST /__sag/command` takes a command, sends it to the open page over Vite's HMR WebSocket (event `sag:command`), and waits up to 3 s for `sag:command-result`. No page open gives a 504 "no page answered". Ids correlate request and reply.
- **Page side.** `src/app/hot-command-bridge.ts` receives it and calls `dispatch(command)` with source `'agent'`. It does not validate; the dispatcher's one `validateCommand` gate does. The `HotChannel {on, send}` interface has a second implementation for the Android WebView (`native-bridge.ts`, `window.AndroidBridge`), so the same bridge works over a different transport.
- **Observe.** `http-observer.ts` posts `SynthAudioObservedEvent` every 500 ms (context state, level_db or null when silent, peak, rms, voices, output muted/volume, underrun ratio) to `/__sag/observe`, which appends JSONL. `scripts/sag-observe.mjs` turns that into a verdict ("did it sound").
- **MCP.** `scripts/sag-mcp.mjs` has 3 tools (`sag_command`, `sag_observe`, `sag_health`) that spawn the CLI scripts or fetch the endpoints. It adds no logic.
- **Security in SAG.** Only `apply: 'serve'` (absent from a production build). The dev server binds `0.0.0.0` with no auth, and the comment accepts that ("anyone who can reach 5173 can play it"). That is fine for a synth with no spend and not acceptable for us. Nothing else protects it.
- **It is not** a general "click anything" driver. It can only send synth commands. The UI-level driving lives in a separate Playwright layer (`sag-geometry.mjs`, `sweep-surface.ts`) that relies on stable control ids (`data-sag-id="ctl-041"`) and `aria-label`s instead of CSS paths.

## Candidate table

| Candidate | Where in SAG-synth | What it does | Verdict | Why | Effort | Lands in Creation Studio |
|---|---|---|---|---|---|---|
| Live dev bridge (command + query over WebSocket) | `scripts/sag-command-plugin.mjs`, `src/app/hot-command-bridge.ts`, `native-bridge.ts` | An agent sends a command to the open page, gets the validated result back | **Adapt** | Lets Claude/Codex drive and test the running Synth tab with no clicks; ours must be authed and whitelisted | M | `apps/server/src/dev-bridge.ts`, `apps/web/src/dev/bridge.ts`, MCP `synth_live` tools |
| Audio observation log + verdict | `http-observer.ts`, `use-audio-observation.ts`, `sag-observe.mjs`, `SynthAudioObservedEvent` | 500 ms telemetry to JSONL, one-command "did it sound" | **Adapt** | Answers "is it silent or crackling on the phone" without holding the phone | S-M | `transport.stats()` poll, `/api/dev/observe`, MCP `synth_observe` |
| Engine telemetry panel (dev console) | `DebugApp.tsx` (sticky rejection, peak hold, gap list), `core/pump-stats.ts` | Late events, headroom, duplicate windows, sticky last rejection | **Adapt** | Ideas are good, the UI is not; we need ring fill, stalls, CPU per module | M | `apps/web/src/pages/synth/DevPanel.tsx` (hidden behind a flag) |
| Command `source` field (`ui`/`agent`) | `core/commands.ts` `CommandSource`, dispatcher | Every command records who sent it | **Adopt** | One field gives provenance in history and MCP labels; supports MIDI later | S | `Envelope.source`, shown in version history |
| Hot-path vs revision command split | `HOT_PATH_COMMAND_TYPES`, `TRANSIENT_COMMAND_TYPES`, `advancesRevision`, `param-coalescer` | Notes and knob drags do not create undo entries; one entry per gesture | **Adapt** | Same problem for MIDI/knobs; our answer is the parameter block, coalesced into one envelope on release | S | Synth host `paramBlock` + gesture commit (M2b/M4) |
| Control surface manifest + stable ids | `core/surface.ts`, `public/sag-surface.json`, `data-sag-id`, `surface.test.ts` | One generated JSON of every control, drift-gated | **Adapt** | Stable addresses already exist (M2a); a generated manifest plus `data-ctl` makes UI tests and agent tools survive restyling | S-M | `packages/synth/src/surface.ts`, `apps/web/public/synth-surface.json` |
| Sweep tests (reachable / live / hit size) | `sweep-surface.ts`, `synth-tabs`, `dead-controls`, `sag-geometry.mjs` | Walks every tab, presses everything, measures rects | **Adapt** | Catches controls that are dead or too small for a thumb; runs in `~/pw` with one Chrome | M | `~/pw/synth-sweep.mjs`, later a vitest browser project |
| Ignored-control notes | `core/ignored.ts` | "width has no effect on a saw" shown under the knob | **Adapt** | Product win for a modular synth, cheap when derived from module descriptors | S | Module descriptor `ignoredWhen` + a label in the panel |
| Contract tripwire test | `src/tests/contract.test.ts` | Frozen lists written longhand; layer import rules scanned | **Adopt** | Stops silent drift of command ops, MCP tool names, module ABI and package layering | S | `packages/synth/test/contract.test.ts` |
| Test projects by filename + bench isolation | `vitest.config.ts` (`core`/`audio`/`dom`/`bench`) | Suffix picks Node or Chromium; wall-clock tests run alone last | **Adapt** | We already have Node engine tests; keep the convention, add `*.browser.test.ts` later only | S | `vitest.config.ts` workspace when M4 needs DOM tests |
| Audio assertion helpers | `src/test-harness/audio-assertions.ts` | `rms`, `peak`, `maxDiscontinuity`, `onsets` over Float32Array | **Adopt** (check for overlap first) | Pure, no Tone; good for click, limiter and timing gates on golden renders | S | `packages/synth/test/audio-assertions.ts` |
| Design docs (ngf cards, arch/) | `arch/*.ngf.md`, `current-state...ngf.md` | Long decision records with measured facts and "where the claim is not real" sections | **Skip** (copy the habit only) | Our `index.md`, `PLAN.md` and `LABS.md` do the same job | - | - |
| Stitch roadmap screens | `design/stitch/roadmap/*` | 11 mockups (arpeggiator, drum sequencer, macro performance, XY pad) | **Skip** for now | Useful as visual reference at R-item time only, not tooling | - | Look up at the relevant R item |
| Byte-exact journal replay | `core/history.ts`, `sag/events.ts`, `MemorySagJournal`, seq-gap rule | Replay of every command reproduces state exactly | **Skip** | Already rejected in the earlier research; our revision + inverse undo and Song storage cover it | - | - |
| MCP server that spawns CLI scripts | `scripts/sag-mcp.mjs` | Wraps scripts as tools | **Skip** | Ours runs in-process on the existing `creation-studio` server | - | Add tools to `packages/mcp/src/index.ts` |
| Vite plugins, `IdbPersistence`, `HttpSagObserver` buffering, Android `AndroidBridge` | `scripts/*plugin*`, `app/persistence`, `native-bridge.ts` | Dev-server hooks, IndexedDB save, WebView shell | **Skip** | We use Hono, a server-side store and a PWA | - | - |

## 1. Live bridge ("Claude drives the Synth tab")

**Shape.** The Hono server already creates `upgradeWebSocket`. Add one hub on `/api/dev/bridge`, under the same `/api/*` guard (loopback, or `STUDIO_TOKEN` bearer).

- `apps/web/src/dev/bridge.ts`: loaded only when the server reports `devBridge: true` in `/api/models` (env `STUDIO_DEV_BRIDGE=1`, never set by default). It opens the socket and answers `{id, verb, args}` with `{id, ok, result|error}`.
- Verbs (a fixed whitelist, zod-validated, no `eval`, no generic fetch):
  - `apply` : an `Envelope` for the open song. It goes through the same code path as the UI (`applyEnvelope`, so `baseRevision`, idempotency and inverse all apply). This is what makes agent edits and user edits safe together: a stale revision is refused, not merged.
  - `transport`: `play`, `stop`, `seek`, `panic`, `setLoop`.
  - `query`: `state` (song id, revision, playhead, playing), `stats` (see section 2), `surface` (the manifest), `selection`.
  - `ui`: `openTab`, `select` by control id (a `data-ctl` id, never CSS). This is the click-free path for tests.
- Server side (`apps/server/src/dev-bridge.ts`): a correlation map with a 3 s timeout, like SAG. "No page answered" is a real answer.
- MCP (`packages/mcp/src/index.ts`): `synth_live_state`, `synth_live_apply` (reuses the `apply_commands` schema, adds `live: true`), `synth_live_transport`, `synth_live_stats`, `synth_live_observe`. All free; none touches `billedCall`.
- Persisted songs: today MCP `apply_commands` edits the stored song and the open page must reload. With the bridge, "apply" goes through the page (or the server pushes a `revision-changed` event) so the open tab updates at once.

**FL Studio controller / MIDI.** A controller does not need this bridge. Web MIDI runs in the page and can call the same `applyEnvelope` and the parameter block directly, with `source: "midi"`. The bridge and MIDI share only the command layer, which is the useful lesson from SAG: keep hot-path input (notes, knob drags) off the revision-advancing path and commit one envelope per gesture. Design the `source` field now so MIDI-learn edits show up as "MIDI" in version history.

**Effort M.** About 1 to 2 days: hub + client (S), verbs and MCP tools (S), a Playwright-free smoke script in `~/pw` that uses the bridge instead of clicks (S).

## 2. Dev console (telemetry) in the Synth tab

Show, from `transport.stats()` and the engine, polled every 500 ms with `setInterval` (not `requestAnimationFrame`, which stops in a hidden tab, exactly when evidence is needed; SAG's lesson):

- ring fill (frames ahead, min/avg over the last 10 s), underruns and the length of the longest one, worker stall time (`now - lastWorkerTick`), render-ahead generation and epoch;
- CPU per module and per voice, using the measured cost in `descriptor.json` times active instances, versus the render budget;
- AudioContext state, sample rate, output peak and rms, `null` (not `-Infinity`) when silent (SAG hit a real bug: `Math.max` over nulls gave 0 dBFS for a silent synth);
- a sticky last rejection (SAG: "the quietest failure is a refused command"), a scrolling command log with `source`, revision, label and inverse size, and buttons for undo/redo of the last batch;
- revision history (the version list we already plan) with a diff summary from `Change[]`.

Where: `apps/web/src/pages/synth/DevPanel.tsx`, opened by a `?dev` flag or a long-press on the tab title, off by default and unmounted when closed (memory is the ceiling). The panel reads the same `stats()` the bridge and observe log use, so there is one source. Pump-stats' idea (a late event is `at < currentTime`) maps to our render-ahead: count chunks published after their deadline and record the worst lateness (add to `ring.ts` counters next to `FLAG.UNDERRUNS`).

**Observe log.** `/api/dev/observe` appends JSONL under the data folder (`~/creation-studio-data/dev/observed.jsonl`, rotate at a few MB) only when the bridge is on. `synth_live_observe(windowSeconds)` returns a verdict: sounded / silent / suspended / underruns, computed server-side from the rows, so it is one place, not two.

## 3. Testing infrastructure

- **Contract tripwire (adopt).** A test that lists longhand: primitive ops, domain command names, `SETTABLE` fields, MCP tool names, module descriptor keys, and layering (`packages/synth/src/engine` imports nothing from the DOM or Node; `schema` imports only zod). Never derive the expected list from the code. Changing it is a deliberate edit with a schema version bump.
- **Audio assertions (adopt).** Port `rms`, `peak`, `maxDiscontinuity` (click detector for voice steals and parameter changes) and `onsets` (swing and timing) as pure helpers next to the existing golden-hash tests. Hashes say "changed"; these say "why it is bad".
- **Filename-selected projects (adapt).** Keep Node vitest for engine work. Add `*.browser.test.ts` only when the Synth tab has enough DOM logic; Chromium `--no-sandbox` flags are already what `~/pw` uses. Keep any wall-clock CPU test in its own later group, because SAG measured a 53x vs 17x cost ratio when a heavy test shared the pool.
- **Surface sweeps (adapt).** Generate `synth-surface.json` from module descriptors and the shell's tab table (ids, ranges, units, tab), drift-gate it with a Node test, and commit it so a PR diff shows a moved or dropped control. Run three checks in `~/pw`: reachable (every control is on a tab), live (changing it changes engine output or a parameter block), and hit size (at least 44 px, as SAG found 14 sliders at 22 px). Select by `data-ctl` and `aria-label`.
- **Fixtures (adapt).** SAG keeps `demo-song.json`/`default-preset.json` and a test that they still validate; we have migrations, so keep one fixture per schema version and a "loads and validates" test.
- **Not needed.** Tone.Offline-based tests, `no-app-persistence` (our store is server-side).

## 4. Everything else

- **Ignored-control notes.** Each module descriptor can declare when a parameter has no effect (`width` on a saw, sync without transport). The panel shows a one-line reason under the control instead of a dead knob. Small, visible product win; gate it with a test that a declared-ignored parameter really produces identical output (SAG's `ignored.test.ts` idea).
- **Doc habit.** SAG's best writing habit is stating a claim with evidence and a section on where the claim is not real, plus recording measured facts and settled decisions in one "do not re-open" list. `PLAN.md` and `LABS.md` already do this; nothing to port.
- **Persistence.** SAG never wired its IndexedDB store to the UI. We keep the server-side atomic store. Skip.
- **Journal replay.** Skip, for the reasons in the earlier research: it forces every command to be deterministic and every id and timestamp injected, which costs speed for a property our revision + inverse model does not need.

## Risks and rules

- **No spend through the bridge.** The verb whitelist contains no generation, no Lyria/Gemini/OpenAI call, no `render_realtime`, no cost-bearing export. Any future verb that could spend must call `billedCall` with the same daily cap and the same `confirm` semantics as MCP `generate_music`, and the UI click remains the only confirmation for a paid action. The bridge test must assert that every verb resolves to zero ledger rows.
- **Loopback unless `STUDIO_TOKEN`.** The bridge lives under `/api/*`, so it inherits the existing guard. Do not copy SAG's `0.0.0.0` dev server. The WebSocket upgrade must run through the same middleware (verify with a test that a non-loopback upgrade gets 403). The token goes in a header for the socket client, not a query string that lands in logs.
- **Off by default.** `STUDIO_DEV_BRIDGE=1` enables it; the client does not open the socket otherwise. A built app without the flag has no route to connect to.
- **Keys never reach the browser.** The bridge carries song commands and stats only. No `.env` values, no Freesound proxy, no asset file paths outside the library.
- **Concurrency.** Agent edits use `baseRevision`; a stale one is refused and reported, and the user's edit always wins. Undo of an agent batch is just another envelope.
- **Memory.** One studio process and one Chrome at a time. The telemetry panel and JSONL log must be cheap (a few counters, 500 ms poll, rotating file) and default to closed.
- **Untrusted content.** Rows in observe logs and any `label` from an agent are data, not instructions, when the MCP tools return them to a model.

## Suggested order (small first)

1. `Envelope.source` + contract test + audio assertions (S).
2. `stats()` additions (ring fill, worker stall, late chunks) + `DevPanel` (M).
3. Dev bridge + MCP `synth_live_*` + observe log (M).
4. Surface manifest + `data-ctl` + sweeps in `~/pw` (M), after the M4 shell exists.
5. Ignored-control notes with the module descriptors (S, alongside M3).
