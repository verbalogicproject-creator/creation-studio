# Task: DK4 lane B2: the Sounds, Samples and kits, Magic and Export windows, and the Dev lamps, Sol `medium`, clone `../cs-dk4-b2`

You are an implementation worker on Creation Studio, a private web DAW for psytrance. You move existing phone sheets into desk windows, **keeping their logic**, the way DK3 lane B did (`apps/web/src/desk/editors/`, `windows/editors.tsx`; read those first: they are your pattern).

## The windows (`apps/web/src/desk/registry.ts` lists what each wraps)

| Window type | Wraps (`apps/web/src/pages/Synth/`) | Ref |
|---|---|---|
| `sounds` | `parts/SoundSheet.tsx` | song; acts on the focused channel, or a channel chooser |
| `samples` | `parts/SamplePicker.tsx`, `parts/PackPanel.tsx` | song |
| `magic` | `parts/MagicSheet.tsx` | song |
| `export` | `parts/ExportSheet.tsx` | song (File → Export opens it as a dialog-sized window) |
| `dev` | `parts/DevPanel.tsx`, `parts/Bench.tsx` | song |

## The task

- **B2.1** Register the bodies in `apps/web/src/desk/windows/tools.tsx`, with registry status "built".
- **B2.2** **Fit a window:**
  - `ResizeObserver` sizing and scrolling inside;
  - desk styles in `apps/web/src/desk/tools/tools.css` under `.desk`;
  - the phone unchanged; every existing test passes unchanged.
- **B2.3** **The Dev lamps:** the status bar (`apps/web/src/desk/StatusBar.tsx`) gains two small lamps: engine state, and underruns (which already show) and agent bridge state (`DevPanel.tsx` `agentStatus`). A click opens the Dev window. That one edit to `StatusBar.tsx` is allowed.
- **B2.4** **Sounds:** applying a Sound is `apply_sound`, as the phone does, and one undo step.
- **B2.5** **Export:** keep `exportApi.ts` and the render-job flow as they are.
- **B2.6** **Native `<select>`s:** use the desk choice control (`apps/web/src/desk/editors/Choice.tsx`).
- **B2.7** **Tests:**
  - each window renders for `psyTemplate()`;
  - the lamps' pure state function;
  - `bodies.test.ts` stays green.

Files you own:
- `apps/web/src/desk/tools/**` and `apps/web/src/desk/windows/tools.tsx`;
- the five entries' `status` in `registry.ts`;
- `StatusBar.tsx` (B2.3 only);
- the listed parts, for minimal optional props only.
## How to work (every DK4 lane)

- **Scope:** do the whole job without asking questions.
- **Never stop the lane for one gap:** build the rest, leave that piece out or disabled with a plain hint, and list it in the report.
- **Where:** work only in your clone (named below).
  - **Codex** can't commit: leave the work uncommitted and list the commits you would make, each ending with "Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>" (Terra: "GPT-5.6 Terra via Codex").
  - **Sonnet** commits after each part, ending with "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>".
  - Never push.
- **Rules:** follow `docs/workers/rules.txt`.
  - The desk is React 19 with zustand selectors that return primitives.
  - There is no DOM test environment: tests render with `react-dom/server` and test pure functions, like `apps/web/src/desk/**/*.test.tsx`.
  - No new dependency, no native `<select>`, no middle dots as separators, no all-caps, no `→` on buttons, sentence case, tabular figures.
- **Where windows go:** register them through `apps/web/src/desk/bodies.ts` `registerBody(type, Component)` in **your own** file under `apps/web/src/desk/windows/`. Set your windows' `status: "built"` in `apps/web/src/desk/registry.ts` (that field only). `bodies.test.ts` checks built == registered.
- **What to reuse:**
  - the song: `useSynth` and `synthStore.getState().edit(label, commands)` (`apps/web/src/pages/Synth/store.ts`), one undo step per action;
  - the session: `apps/web/src/pages/Synth/session.ts`;
  - opening other windows: `workspaceStore.getState().open(type, ref)` and `openPlugin(address)` (`apps/web/src/desk/workspace.ts`);
  - drops: `readDrag` (`apps/web/src/desk/drag.ts`).
  - The DK3 Mixer (`apps/web/src/desk/mixer/`, `windows/mixer.tsx`) and editors (`apps/web/src/desk/editors/`) are the patterns to copy: a pure `model.ts` with tests, plus a window component and scoped CSS under `.desk`.
- **Gates:**
  - typecheck while you work: `npx tsc -p apps/web --noEmit`;
  - the focused tests of your files plus `npx vitest run apps/web/src/desk`;
  - `npm run build` once at the end.
  - Never the whole suite, never `flock`, no browser, and no process left running.
- **Report:**
  - each part: Done, Blocked (the reason and one question) or Cancelled;
  - the commits;
  - the files;
  - the gate results with numbers;
  - the Chrome checks for the coordinator;
  - cite `path:line`.
