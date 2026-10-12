# @creation-studio/synth

The Synth tab's pure core: the song format, the commands that edit it, and the engine that plays it. Everything the page, the desk, the server, the CLI and the MCP server know about a song comes from here.

**The rule:** the song is the bus; the connections table is the patch bay. Views never talk to each other. Each one reads the song and edits it through command envelopes, and the engine plays what the song says.

## Entry points (`exports`)

| Import | What |
|---|---|
| `@creation-studio/synth` | Schema (`schema/`), `commands.ts` and `routing.ts` (commands with inverses), `validate.ts`, `refs.ts`, `migrate.ts`, `project.ts` (`.csp`/`.cspz`), the engine (`engine/`), the host (`host/`), MIDI, shapes, sing |
| `@creation-studio/synth/browser` | The browser transport (`host/browser/transport.ts`): render-ahead Worker, ring, meters, live monitoring |
| `@creation-studio/synth/node` | Server-side parts (`node/`): store, render, export with the release report, jobs, freeze, fit, project import/export, the Copilot's prompt and validation |
| `@creation-studio/synth/surface` | The glassbox surface graph (`node/surface/`): extract, findings, retrieve, pack, gate, cite, eval; the committed `surface-graph.json` |

## Layers

- **`schema/`**: song format 2, patches, Sounds, presets, the patch bay, specs and ports, addresses, the workspace and the project file. Only the coordinator changes `schema/**`, `commands.ts` and `validate.ts`.
- **`engine/`**: the shared-memory engine (`core.ts`), `compile.ts` with `graph()` (the planner, routing order, latency compensation), the native units (Drum Kit, Sample Synth, Wavetable, Psy FX sequencer, modulators), and `convert.ts` (the one converter shared by the page and the engine).
- **`host/`**: render-ahead playback, live monitoring, the analysis feed, taps, the voice feed, telemetry, recording and note repeat.
- **`node/`**: Node-only code. The browser never imports it.

## May import

`@creation-studio/core` (types and config, in `node/` only), `@creation-studio/glassbox` (in `node/` only: the surface graph and the Copilot), `zod`, `fflate`, `signalsmith-stretch`. It never imports `apps/*`, React or the DOM. Code outside `node/` stays free of Node APIs, because it runs in the browser and in Workers.

## Tests

`npx vitest run packages/synth`. Goldens change only on purpose (`UPDATE_GOLDENS=1`). Rebuild the surface graph with `UPDATE_SURFACE_GRAPH=1`, after `UPDATE_SAG_SURFACE=1` when the SAG file changed. Tests never pin measured numbers such as `cpu`.
