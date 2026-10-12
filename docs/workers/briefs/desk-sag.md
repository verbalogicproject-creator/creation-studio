# Task: SAG for the desk: architectural awareness, so an agent can find, open, see, click and play everything by identity. Sol `high`, clone `../cs-sag`

You are an implementation worker on Creation Studio, a private psytrance DAW (React 19, zustand, a desk of floating windows).
- **Where:** work only in `../cs-sag` (branch `codex/sag`).
- **Commits:** Codex can't commit: list the commits you would make ("Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"). Never push.
- **Gaps:** never stop for one gap. Write your report only to the `-o` file.

## Where this comes from (read it first, it is the design)

The user's own SAG layer in `~/Desktop/codex/my_project/SAG-synth/` (read only, never edit it):
- `arch/sag-playwright.ngf.md` (the claim, the evidence, where it is NOT real), `arch/clients.ngf.md`, `arch/contract.ngf.md`;
- `src/core/controls.ts` (the mint: flat ids, append-only, and why), `src/core/surface.ts` (the declared surface: one committed document joining identity, words, placement, range and wiring; drift-gated), `src/clients/synth/controls/types.ts:73` (the attributes on the **interactive element**, never a wrapper);
- `scripts/sag-geometry.mjs` (walk the nav, read real rects, join to the surface, gate), `scripts/sag-command-plugin.mjs` and `sag-mcp.mjs` (the act and observe seams).

Its principle: an assistant that reasons through these declarations must never "confidently point at the wrong knob", so the foundation is exact: a declaration cannot be wrong about a rect, only silent; geometry is only as honest as the element the identity sits on.

## What Creation Studio already has (build on it, do not duplicate)

- `data-ctl` hooks on commands and buttons (`grep -rn data-ctl apps/web/src`), `data-port` anchors on parameters (`packages/plugin-ui/src/bridge.ts` `portAnchor(address, param)` = `<addressKey>#<param>`; strips and sources in `apps/web/src/desk/cables/anchors.ts`).
- The registry of windows and commands (`apps/web/src/desk/registry.ts`), the module catalogue with every parameter's spec (`apps/web/src/desk/catalog.ts`), the window opener and plugin chooser (`apps/web/src/desk/workspace.ts`, `windows/plugins.tsx`).
- The agent bridge: verbs in `apps/server/src/bridge-verbs.ts` (strict list, no spend verbs, off unless `STUDIO_DEV_BRIDGE=1`), the page handler `apps/web/src/pages/Synth/bridge-handler.ts`, MCP `synth_live_*` in `packages/mcp/src/`.
- The console director (`@creation-studio/director`, `apps/web/src/debug/director.ts`): every act should be a journey.

## The task

1. **Identity on the interactive element.** Every desk control carries `data-sag-id` (and keeps `data-ctl`/`data-port`): parameters `p:<addressKey>#<param>` (the port anchor, put on the element that takes the input: a knob's `role="slider"`, a segment group's `role="radiogroup"`, a latch's button), mixer strips `s:<owner>/<param>`, commands `c:<commandId>` (every registry command's menu item, key and toolbar button), windows `w:<type>` (+ `:<ref>` for per-target windows), browser items `b:<section>:<id>`, cable sources `src:<sourceAnchor>`. Ids are stable meaning, never layout (no indexes, no positions). A small helper produces them (`apps/web/src/desk/sag/ids.ts`), so no component formats its own.
2. **The declared surface.** `apps/web/src/desk/sag/surface.ts` builds one document from the registry (windows, commands with menus and keys), the module catalogue (every module's parameters: name, label, range, unit, choices, cablable, its id pattern) and the faces' layouts (which plate a parameter sits on): written to `apps/web/public/sag-surface.json`, committed, drift-gated by a test (like SAG-synth's `surface.test.ts`). No timestamps. Song-dependent ids (tracks, nodes) are described by their pattern, not listed.
3. **The live surface and the act seam (dev only).** `window.__sag` installed only with `?dev=1` or when the agent bridge is on:
   - `list(filter?)`: every `data-sag-id` present now with its window, its name, its value (`aria-valuenow`/`aria-valuetext`), visible or not, and its rect;
   - `find(words)`: resolve speakable words to ids, ranked ("bass cutoff" → the Psy Bass face's `p:channel:bass/instrument/inst#cutoff`; "play" → `c:transport.play`), using the surface's words and the song's track names;
   - `open(id)`: open and focus the window that hosts it (a parameter opens its module's face through the plugin opener; a command needs no window), then scroll it into view;
   - `act(id, action)`: `click`, `set` (a value in the parameter's units, through the bridge's gesture, `begin`, `set`, `commit`: one undo step, **never** a direct engine write), `press`/`release` (a key or note), `menu` (a parameter menu item by id). Each act is a director journey (`kind: "gesture"` or `"command"`), and returns `{ ok, journey, value }`.
4. **Bridge verbs and MCP.** Add `ui.surface`, `ui.find`, `ui.open`, `ui.act` to `apps/server/src/bridge-verbs.ts` (zod-checked, no spend, same three locks as the existing verbs) and the page handler; MCP tools `desk_surface`, `desk_find`, `desk_open`, `desk_act`, `desk_report` (the director's collaborative report) beside `synth_live_*`. The CLI gets `studio desk find|act|report` if it fits the existing `studio` live commands.
5. **Live geometry.** `apps/web/scripts/sag-geometry.ts` (Playwright, like the `~/pw` checks; it runs against a server URL given on the command line and the "Browser checks" song id from `~/pw/.check-song`, never another song): open every window type and every module face on the check song, harvest `{ id, rect, interactiveRect, visible }`, join to the surface, write `.sag/surface-geometry.json` (git-ignored), and **gate**: exit 1 for a drawn control whose id the surface does not know, a declared control drawn at zero size or off-screen, or a hit box below 20 px on the desk (report, do not fail, on declared-but-not-drawn: a window not opened is not a bug).
6. **Tests:** the id helper, the surface drift test, `find` ranking, `act set` producing exactly one command envelope, the bridge verbs' argument checks, the MCP tools' schemas. The coordinator runs the geometry script in Chrome.

## Rules

Never bypass the song's commands or the bridge's gestures to change anything; never import `apps/web` from `packages/plugin-ui` (the faces only get the attribute through the kit: add it in `packages/plugin-ui/src/kit/*` via the `Port`/`stateProps` path, from the bridge's address); no native `<select>`, no middle dots, no hard-coded colours; never `packages/synth/src/schema/**`, `commands.ts`, `validate.ts`.

## Gates

`npm run typecheck`, `npx tsc -p apps/web --noEmit`, `npx vitest run apps/web/src/desk packages/plugin-ui apps/server/test packages/mcp/test packages/cli/test apps/web/src/debug`, `npm run build`. Never the whole suite, never `flock`, no browser, no process left running.

## Report

Parts 1–6: Done, Blocked or Cancelled. The commits. The surface's counts (windows, commands, modules, parameters). Chrome checks for the coordinator. Cite `path:line`.
