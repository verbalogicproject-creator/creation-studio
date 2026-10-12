# Task: DK3 lane A: the full Mixer window (P2.4) on the routing commands the graph engine runs

You are an implementation worker on Creation Studio, a private web DAW and media studio. The stack is a React 19 and Vite web app, with zustand and vitest. There is **no DOM test environment**: tests render markup with `react-dom/server` and drive handlers and pure functions, like `apps/web/src/desk/*.test.tsx`.
Infer the scope from this brief and do the whole job without asking questions. **Never stop the whole lane for one gap:** if a contract you need is missing, build everything else, leave that one control out (or disabled with a plain hint), and list the gap in the report. Make reasonable assumptions; end with a finished edit or a named blocker plus one targeted question.
If you re-read or re-edit the same files without progress, or a command is denied, do not retry it: try one other approach, then stop and report.
Today is 2026-10-11. Claim only what you read in the repo; say "not found" otherwise.
Work only in this folder (`../cs-dk3-a`, a local clone on branch `codex/dk3-a`). Codex cannot commit: leave the work uncommitted and list the commits you would make, one per part, each ending with "Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>". Never push.
Two others work at the same time:
- **Lane B** (Sol) moves the Playlist, Piano roll, Step sequencer and Channel rack into windows.
- **The Kit lane** (Sonnet) builds the plugin kit in `packages/plugin-ui/`.

The coordinator owns the Plugin and Instrument windows. Touch only the files under "Files you own".

## Read first

- `CLAUDE.md`, `AGENTS.md`, `HANDOFF.md`.
- `docs/design/workspace-spec.md`: §2, §5 and the mixer parts.
- `docs/reviews/how-it-works-2026-10-11.md`: §1 (the walkthrough: duck, sends, delay into reverb, a sidechained pad, a parallel branch), §2.3 (how the user links effects, items 1, 2, 3 and 6) and §7.5 (the domain commands).
- `LABS.md` §66–§68: the graph engine, keys, pad outputs and monitoring.

The commands you build on (`packages/synth/src/routing.ts`; the coordinator owns it, so don't edit it):
- `add_insert`, `remove_insert`, `move_insert`, `add_branch`, `set_bypass`, `set_params`;
- `add_bus`, `remove_bus`, `set_output`, `add_send`, `set_send`, `remove_send`, `set_key`;
- `set_pad_output`, `remove_track`.

The desk:
- `apps/web/src/desk/bodies.ts` (`registerBody`);
- `drag.ts` (`readDrag`);
- `workspace.ts` (`openPlugin(address)`, which opens the coordinator's Plugin window, a placeholder until it lands);
- `catalog.ts` (`MODULE_CATALOG`: id, name, version and category of every module; `moduleSpec` for ports and parameters);
- `registry.ts`.

Existing mixer logic to reuse, not copy:
- `apps/web/src/pages/Synth/fx.ts`, `hqfx.ts`, `tracks.ts` and `params.ts`;
- `meters.ts`, and `audio.ts` `sampleMeter`;
- `parts/MixerView.tsx` (the phone's mixer: read it, keep it working).

## The task

**A1. The Mixer window.** Register it in `apps/web/src/desk/windows/mixer.tsx` and set the mixer entry's `status: "built"` in `registry.ts`; that is your only `registry.ts` edit.
- **One strip per channel, then the return and group buses, then the master.** Each strip has:
  - name and colour;
  - meter, fader (dB), pan and mute; solo on channel strips only (buses and the master have no solo: the engine solos channels, `compile.ts:436`);
  - the output picker (`set_output`: the master or any group bus; no cycles; the validator's refusal is shown in words);
  - insert slots;
  - sends;
  - the key picker on any insert with a key port.
- **Insert slots:**
  - each slot shows its module's name, a bypass latch (`set_bypass`) and opens the Plugin window on a click (`openPlugin(address)`);
  - drag a slot to reorder it (`move_insert`);
  - remove a slot (`remove_insert`, which also removes its cables);
  - the "+" list holds every effect and utility in `MODULE_CATALOG`, with a search field and grouped by category. A choice is `add_insert`. "Add a parallel branch" on a wire is `add_branch` with a Blend.
- **Sends:**
  - the send matrix: track × bus, including bus to bus;
  - a level per cell (`add_send`, `set_send`, `remove_send`), and pre/post;
  - a cycle is refused in words.
- **The key picker** (`set_key`): any channel or bus, before or after its fader, or "Own signal" (no key).
- **Drum Kit pad outputs:** on a Drum Kit channel, "Pads to their own strips" lists pads 1–8. Choosing a pad makes an audio-less channel with `source {channel, pad}` through `set_pad_output`, and the pad's strip appears.
- **Buses and groups:** create a return or a group (`add_bus`); delete one (`remove_bus`, which reroutes its users, so say where they go before you confirm).
- **Drop targets** (`readDrag`):
  - a `module` (effect or utility) on a slot or a strip's empty slot area adds it there;
  - a `preset` on a slot applies it (`apply_preset`, once lane P ships presets; until then a preset drop is refused in words);
  - a `node` dragged from another slot moves or copies it.
- **Meters** come from the engine (`sampleMeter`) on one `requestAnimationFrame` loop for the whole window, read only while the window is visible and the audio runs. Use no timers per strip.
- **Live targets** (`params.ts` `ParamTarget`, the coordinator added them after your first run): a send from a bus is `{kind:"send", channel: <bus id>, bus, param:"gainDb"}`; the master takes `gainDb`, `pan` and `mute`; buses take `gainDb`, `pan`, `mute`.
- **Edits:** every edit is one undo step through the store's `edit(label, commands)` (or `session`). Gestures on a fader or knob move the engine live and commit on release. Use `liveParam` and `setTouched` the way `parts/FxControls.tsx` and the faders do.
- **Size:** it fits 1280×560 at the default size and scrolls horizontally inside itself when strips overflow. Styles go in `apps/web/src/desk/mixer/mixer.css`, scoped under `.desk`, with the workspace tokens.

**A2. Pure model and tests.**
- **`apps/web/src/desk/mixer/model.ts`:** the strips from a song (order, outputs, sends, keys, pad strips), the "+" list, which outputs and sends would make a cycle (greyed, with the reason), and the command lists each action makes.
- **Tests:**
  - every action's commands apply to `psyTemplate()` through `applyEnvelope` without error;
  - a cycle is refused;
  - `remove_bus` reroutes;
  - a pad output gives a new strip;
  - the "+" list contains all four utilities;
  - the window renders for the template with no throw;
  - `bodies.test.ts` stays green.

## Files you own

- New: `apps/web/src/desk/mixer/**` and `apps/web/src/desk/windows/mixer.tsx`.
- Edit: the mixer entry's `status` in `apps/web/src/desk/registry.ts`.
- Edit, only to share a helper (behaviour unchanged, their tests green): `apps/web/src/pages/Synth/fx.ts`, `hqfx.ts`, `meters.ts`.
- Tests next to these.

Don't touch:
- lane B's files (`desk/editors/**`, `windows/editors.tsx`, `ProjectWindow.tsx`, the playlist/roll/drum/rack parts);
- `Desk.tsx`, `bodies.ts`, `drag.ts`, `workspace.ts` or `session.ts`;
- `store.ts`, `audio.ts`, `parts/MixerView.tsx` or `synth.css`;
- `packages/**`.

If a command is missing or wrong, stop and describe it: the routing schema is the coordinator's.

## Rules

Read `docs/workers/rules.txt` (non-negotiable). Also:
- No new dependency.
- No native `<select>` (use a menu or segments).
- No middle dots as separators, no all-caps labels, no `→` on buttons, no monospace numbers (use tabular figures).
- zustand selectors return primitives or are memoised.

## Gates

- `npm run typecheck`, `npm run build`, and the focused tests: `npx vitest run apps/web/src/desk apps/web/src/pages/Synth/{fx,hqfx,meters,mixer,tracks}*`, plus any test file you touch.
- Never the whole suite, never `flock`.
- Don't open a browser. List the Chrome checks for the coordinator.

## Report

- For A1 and A2: Done, Blocked (the reason and one question) or Cancelled.
- Then:
  - the commits you would make;
  - the files changed;
  - the gate results with numbers;
  - any command or file change you need from the coordinator;
  - the browser checks.
- Cite `path:line` for every claim.
