# Task: IF build lane: **Psy Bass** (`psybass`, mockup `psybass.html`, "the beat") and **Acid** (`acid`, mockup `acid.html`, "the line"; its step lane is `StepLane` on `bridge.context`, and "Play the line" plays the pattern's notes through `bridge.audition` at the song tempo from `bridge.get("bpm")`, only while the song is stopped)

You are a Sonnet implementation worker on Creation Studio, a private web DAW for psytrance. Work only in `../cs-if-bass-acid` (branch `claude/if-bass-acid`). Build these two instrument faces to the approved design.

## Read only this

- **`docs/design/instrument-spec.md`:** the spec, which wins.
- **Your instruments' mockups** in `docs/design/instruments/claude/*.html` and their shared `family.js` / `family.css`. These are the design: match the layout, the words and the interactions. They run in a browser, but you can't open one, so read them.
- **The kit you build with** (`packages/plugin-ui/src/kit/`, frozen: don't edit it; if you need a change, describe it in the report):
  - `Knob` (`bridge`, `param`, `label`, `size: "L" | "S"`, `item` for `percent`/`unit`/`taper`);
  - `Segments` (`glyphs`, `compact`);
  - `Latch`, `Glass`, `Readout`, `Meter`, `PresetStrip`;
  - `useAnalysisFeed` / `paintSpectrum` (`kit/feed.ts`);
  - from `kit/Instrument.tsx`: `WaveGlyph`, `wavePath`, `RatioDrum`, `KeyStrip`, `EnvelopeGraph`, `StepLane`, `laneSteps`, `noteName`.
- **The bridge** (`packages/plugin-ui/src/bridge.ts`):
  - `get` / `begin` / `set` / `subscribe`;
  - `audition` (noteOn, noteOff), `context` (`pattern(): PatternView`, `subscribe`);
  - `action("note-toggle" | "note-accent" | "note-slide" | "note-pitch" | "pad-sample" | "pad-copy" | "pad-clear", …)`.
  - A drag is one gesture: `begin` → `set` while moving → `commit`; Escape → `cancel`.
- **The pattern to copy:**
  - `packages/plugin-ui/src/proeq/ProEqFace.tsx` (a custom face: `FaceProps = { bridge, host, history }`, the glass, handles, a readout, `useAnalysisFeed`);
  - `packages/plugin-ui/src/faces.tsx` (`AutoFace`, `platesFor`);
  - `packages/plugin-ui/test/proeq-face.test.tsx` (tests on `mockBridge`).
- **Real parameters** are in `apps/web/public/wam/<id>/descriptor.json`. Choice names are in `packages/plugin-ui/src/layouts/instruments.ts` (`ACID_WAVES`, `ACID_DIST_TYPES`, `FM_WAVES`, `FM_LFO_SHAPES`, `FM_LFO_TARGETS`, `LITE_*`). Every control is a real parameter or a bridge action, and each module's host-written and note-driven parameters (bpm, retrig, gate, gain, freq) never get a control.

## How to build

- **Where:** each face is one folder, `packages/plugin-ui/src/instruments/<id>/` (the face component `<Name>Face.tsx`, its CSS `<id>-face.css`, and an `index.ts`). Add a `package.json` export `"./instruments/<id>"` and `"./instruments/<id>.css"` (that edit to `packages/plugin-ui/package.json` is allowed).
- **Don't edit:** `kit/`, `faces.tsx`, `instruments/InstrumentFaces.tsx` (the old interim faces; the coordinator retires them) or `apps/**`. The coordinator registers your faces on merge.
- **CSS:** scoped under `.pf`, with the family tokens (`--pf-*`). Faces are 960 px wide; the height follows the spec.
- **Behaviour:**
  - reduced motion freezes animation;
  - one undo per gesture;
  - the readout shows set and applied when a cable moves a parameter (`Readout`).
- **Tests** (`packages/plugin-ui/test/<id>-face.test.tsx`), on `mockBridge`:
  - the face renders;
  - every control's `data-port` is a real parameter;
  - no `<select>`, no "·", no all-caps;
  - the glass shows what the spec says (count handles, steps, operators);
  - each gesture helper's undo count, with the pure maths split into functions and tested.

## Rules and gates

- Follow `docs/workers/rules.txt`. **Never stop the lane for one gap.**
- **Commits:**
  - **Codex** leaves the work uncommitted and lists the commits it would make (ending with its Co-Authored-By trailer: "GPT-6.1 Sol via Codex" or "GPT-5.6 Terra via Codex" <noreply@openai.com>).
  - **Sonnet** commits after each face ("Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>").
- **Gates:**
  - typecheck while you work: `npm run typecheck`;
  - `npx vitest run packages/plugin-ui`;
  - `npm run build` once at the end.
  - Never the whole suite, never `flock`, no browser, and no process left running.
- **Report:**
  - per face: Done, Blocked (the reason and one question) or Cancelled, plus the one-line idea for any face the spec only sketches;
  - the files;
  - the gate results with numbers;
  - the Chrome checks to run;
  - cite `path:line`.
