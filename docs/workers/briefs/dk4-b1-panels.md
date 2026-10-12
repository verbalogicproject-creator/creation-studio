# Task: DK4 lane B1: the Modulators, Macros, Shape and Cables windows, Terra `xhigh`, clone `../cs-dk4-b1`

You are an implementation worker on Creation Studio, a private web DAW for psytrance. You move four existing phone views into desk windows, **keeping their logic**, the way DK3 lane B moved the Playlist and rolls (`apps/web/src/desk/editors/`, `windows/editors.tsx`; read those first: they are your pattern).

## The windows (`apps/web/src/desk/registry.ts` lists what each wraps)

| Window type | Wraps (`apps/web/src/pages/Synth/`) | Ref |
|---|---|---|
| `modulators` | `parts/ModulatorPanel.tsx` | song |
| `macros` | `parts/MacrosView.tsx`, `parts/SurfaceControls.tsx`, `parts/MarkedSheet.tsx` | song |
| `shape` | `parts/ShapeEditor.tsx`, `controls/XYPad.tsx` | `{kind:"shape", id}` (multi) |
| `cables` | `parts/CableSheet.tsx`, `parts/Wire.tsx` | song |

## The task

- **B1.1** Register the four bodies in `apps/web/src/desk/windows/panels.tsx`, with registry status "built".
- **B1.2** **Fit a window, not a phone:**
  - size to the window (`ResizeObserver`) and scroll inside;
  - desk styles in `apps/web/src/desk/panels/panels.css` under `.desk`;
  - the phone page unchanged; every existing test of those parts passes unchanged.
- **B1.3** Where a part opens a phone sheet or switches the phone's view, the desk version opens the matching window instead:
  - a shape opens a `shape` window with its ref;
  - a cable's target opens the Plugin window (`openPlugin`).
- **B1.4** **Native `<select>`s** in these parts: pass a desk choice control the way DK3 lane B did (`apps/web/src/desk/editors/Choice.tsx`, the `Select` prop pattern in `DrumRoll.tsx`).
- **B1.5** **Tests:**
  - each window renders for `psyTemplate()` without throwing;
  - `bodies.test.ts` stays green;
  - the open-window flows are pure functions, each tested.

Files you own:
- `apps/web/src/desk/panels/**` and `apps/web/src/desk/windows/panels.tsx`;
- the four entries' `status` in `registry.ts`;
- the listed parts, for minimal optional props only, with phone behaviour unchanged.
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
