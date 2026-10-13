# Task W3: the Wavetable upgrade, phase 3: the matrix and the drag-to-knob feel. Sol `high`, clone `../cs-wt-w3`

The user chose this for the Oracle wave (2026-10-13). W1 and W2 are merged: envelopes 3 and 4, filter 2, LFOs 1–4 with drawn shapes.

You are an implementation worker on Creation Studio (a private web DAW + media studio). Infer the scope from this brief and
do the whole job without asking questions. Make reasonable assumptions; end with a finished edit or a named blocker plus one
targeted question. If you re-read or re-edit the same files without progress, or a command is denied, do not retry it: try one
other approach, then stop and report. Today is 2026-10-13. Claim only what you read in the repo; say "not found" otherwise.
Codex cannot commit: leave the work uncommitted and list the commits you would make, each subject ending with
"Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"; never push.

## Read first
- The research `docs/synth/research/serum-vital-wavetable-research-2026-10-12.md`: §2 (what exists), §6 (the architecture), **§7 (the UX proposal, items 1–5 and 8)** and **§8 W3 (scope and acceptance)**.
- LABS §72, §86, §108 and §109.
- `CLAUDE.md` and `docs/workers/rules.txt`.
- The code: `packages/synth/src/engine/wavetable.ts` and `wtmod.ts`, the face `packages/plugin-ui/src/instruments/wavetable/`, the kit (`packages/plugin-ui/src/kit/`: `Knob.tsx` rings, `ParamMenu.tsx`), `packages/plugin-ui/src/bridge.ts` (ParamBridge v1), `apps/web/src/pages/Synth/wavetable.ts`.
- **Licences:** Vital is GPL-3.0, so do not read or port its source. Serum is closed: copy features only.

## The task (research §8 W3)
1. **Matrix members,** appended only and never renamed:
   - `modN_curve` (−1..1, 0 = linear: the old behaviour, bit-identical);
   - `modN_bipolar` (0/1);
   - `modN_aux_source` and `modN_aux_depth` (the route is scaled by the aux source's value);
   - slots 9–16;
   - macros 5–8;
   - aftertouch and pitch-bend sources (appended to the sources list; never reorder it).

   All are descriptor parameters. Every new one goes into the layout, or is marked hidden.
2. **Source chips:** a strip with one chip per modulator (ENV 2/3/4, LFO 1–4, RAND, MACRO 1–8, VEL, KEY, WHEEL, AT, BEND). Each has a colour and a live mini readout (voice 0 through the existing applied read-back). Build them as a kit component (`ModChip`) so other faces can reuse them.
3. **Drag to modulate:**
   - Dropping a chip on any knob creates a route in the next free slot: one command envelope, default depth 0.5, bipolar for LFOs and unipolar for envelopes.
   - The knob wears a ring in the chip's colour, one ring per source: extend the existing ring to several.
   - While dragging, show a ghost-ring preview.
   - Alt-drag a modulated knob edits its newest route's depth. Shift+Alt toggles bipolar.
   - Right-click opens `ParamMenu` with a "Modulate with…" submenu, which lists the routes with depth and remove.
   - **Every drag action has a keyboard path** (the no-loose-ends gates apply).
4. **The Matrix tab** ("Routes" renamed "Matrix"): a table of source, amount, destination, aux source, aux amount, curve (a small draggable curve), bipolar, bypass and live value. Slots 9–16 appear on demand. The tab badge counts routes.
5. **ParamBridge:**
   - If the face needs a new bridge call to add or edit a route, add it as an **optional** method in `packages/plugin-ui/src/bridge.ts`, documented as optional for older hosts.
   - Implement it for the desk in a separate, small commit in `apps/web/src/pages/Synth/pluginbridge.ts`, with its own test. The coordinator reviews that contract change.
   - Prefer plain parameter writes through the existing bridge when they suffice. Matrix slots are parameters.
6. **Acceptance** (research W3):
   - `curve 0` with `bipolar 1` reproduces the old depth behaviour exactly; test it against the current build.
   - An aux source scales a route by its value.
   - A patch-bay cable to `modN_depth` still works.
   - `wording.test.ts` passes.
   - Offline render equals live.
   - 60 s at the extremes stays finite.
   - CPU: the same-session old-vs-new bench. Run the short one (the full 20 s × 5 doesn't fit your sandbox) and say so; the coordinator runs the full one.
   - Two Sounds: a macro that opens the filter and brightens the position at once (two routes from one macro), and velocity to cutoff with a curve.
   - An audition script that renders curve 0 vs 0.6 for a velocity-to-level route, solo, measured against each other.

## Rules
- Work only in `../cs-wt-w3` (branch `codex/wt-w3`).
- **Files you own:**
  - `packages/synth/src/engine/{wavetable,wtmod}.ts`;
  - the wavetable descriptor and its tests;
  - `apps/web/src/pages/Synth/wavetable.ts`;
  - the wavetable face folder and its layout entry;
  - new kit components (`ModChip`) and the ring extension in `packages/plugin-ui/src/kit/` (ring and menu changes must keep every other face's tests green);
  - the optional bridge method (item 5);
  - new Sounds;
  - an audition script;
  - a new LABS section at the end;
  - `docs/workers/reports/wt-w3.md`.
- **Never:** the schema, `commands.ts`, `validate.ts`, `events.ts`, other engine units or other modules. No browser, no network, no spend.

## Gates
- `npm run typecheck`.
- Focused tests: `packages/synth/test/wavetable*`, `packages/plugin-ui`, the wavetable face, Sounds and table tests in `apps/web/src/pages/Synth/`, and `apps/web/src/desk/wording.test.ts`.
- `npm run build` and the licence audit.
- At the end, regenerate SAG, then the surface graph.
- Never the whole suite, never `flock`, nothing left running.

## Report
`docs/workers/reports/wt-w3.md`:
- Done or Blocked per part.
- Bit-identity, the acceptance numbers, the short-run CPU.
- What needs Chrome: the drag, ring, undo and keyboard path. The coordinator runs a `~/pw` script on the "Browser checks" song.
- What needs the user's ear.
