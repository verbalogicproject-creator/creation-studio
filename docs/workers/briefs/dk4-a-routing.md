# Task: DK4 lane A: the Routing view (the node graph of the song's audio), Sol `high`, clone `../cs-dk4-a`

You are an implementation worker on Creation Studio, a private web DAW for psytrance. The desk is the desktop workspace: floating windows behind `?desk=1`.

## Read only this

- `docs/reviews/how-it-works-2026-10-11.md` §2.3, "How the user links effects", item 4 (the Routing view).
- `packages/synth/src/routing.ts` lines 19–60: the commands, and don't edit them.
  - `add_insert {owner, patch, node, onEdge?}`, `remove_insert`, `move_insert {address, onEdge}`;
  - `add_branch {owner, patch, edge, node, blend}`;
  - `connect_audio {owner, patch, id, from:{node,port}, to:{node,port}, delaySamples, gain?}`, `disconnect_audio`, `set_edge`;
  - `set_key`, `set_output`, `add_send`, `set_bypass`.
  - A patch's nodes and edges are in `song.channels[].inserts` / `instrument`, `buses[].inserts`, `master.inserts`. The implicit nodes are `in` and `out`.
- `packages/synth/src/schema/spec.ts` `portsOf(spec, "in"|"out", kind?)` and `PortSpec` (`role: "key"` is a sidechain port). Specs come from `specOf(id)` in `apps/web/src/desk/catalog.ts` (with the DSP port counts).
- `apps/web/src/desk/mixer/model.ts`: reuse its cycle checks, its output and send choices, and its refusal words. Don't duplicate them; import them.

## The task

**A1. The Routing window** (`apps/web/src/desk/routing/**` plus `windows/routing.tsx`), custom SVG with no new dependency:
- **Layout:** columns, left to right:
  - each channel, with its instrument node then its insert chain as boxes;
  - the buses with their chains;
  - the master.
  - Edges are the patches' audio edges (curved paths). Channel and bus outputs, and sends, are drawn as wires into their targets.
  - Pan and zoom with the wheel, Ctrl-wheel and drag on empty space. Fit on open.
- **Ports:** a round dot for audio, a notch for a key port, both from the module's spec. Drag from an out port to an in port to `connect_audio`, and refuse in words what the validator would refuse (cycles without a delay, wrong kinds).
- **On a wire, right-click** (a desk `ContextMenu`):
  - "Insert effect…" (the Mixer's "+" list, then `add_insert onEdge`);
  - "Add a parallel branch…" (`add_branch` with Blend);
  - "Delete wire" (`disconnect_audio`).
- **On a node:** a click opens its Plugin window (`openPlugin`); right-click offers Bypass, Remove and Move to…; a drag moves its box (the layout is the view's own, kept in the workspace `windows[].ref` if possible, else local; no song data).
- **Key ports:** a click opens the Mixer's key picker choices (`set_key`).
- **Drops:** a `module` drag from the browser onto a wire inserts it there (`readDrag`).

**A2. A pure model plus tests** (`routing/model.ts`):
- the graph from a song (nodes, ports, edges, and wires between owners);
- the command each gesture makes;
- the refusals.
- **Tests:** on `psyTemplate()`, every action's commands apply through `applyEnvelope` without error; a cycle is refused; a branch adds exactly a Blend and two edges.

Files you own: `apps/web/src/desk/routing/**`, `apps/web/src/desk/windows/routing.tsx`, and the routing entry's `status` in `registry.ts`.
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
