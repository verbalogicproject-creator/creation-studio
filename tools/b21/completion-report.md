# B21 report

Branch: `codex/b21`. Implementation commit: `5ac07bf`. Started by merging `1adf8a3`; the WIP was finished rather than replaced. No push or merge into master.

## Behavior

The page enables engine-owned controls. Instrument/effect parameter slots receive base values; surface controls, macros and hold flags go through the transport's node APIs. Knob gestures edit their saved bases and keep one undo step. Unrelated song edits preserve a control's live drag value.

Instrument/effect modulation rings, control/macro displays, XY dots and Pro EQ response handles read applied values from the engine. Parameter polling is limited to visible cabled targets. Read-back is from the render cursor and can lead audible playback by the buffered audio (405 ms observed in the final browser run); it is not synchronized to the audible frame.

The dev bridge has `engine.applied {key,param}` → `{value}` or `{value:null}`. Its argument schema remains strict, and existing bridge enablement and Origin/Host checks remain in force.

## Evidence

- Typecheck and app build pass on the final code.
- Final full regression: 124 files, 2,329 tests passed, 25 existing skips. The focused synchronization run also passes 66 tests, including three new audio-session contracts.
- Sellable licence audit passes. DSP binaries and equations did not change; no new CPU measurement was made. The existing Pro EQ CPU figure remains its earlier descriptor measurement, not a measurement of the display polling.
- Final 412 × 900 browser run passes Acid slider cutoff, undo/redo, base-knob editing under a cable, and XY → Pro EQ handle read-back. Zero underruns, zero worker stalls, no page errors, no horizontal page overflow. Headless Chrome refused Wake Lock.
- Offline engine demo: 10.431 seconds, stereo 24-bit/48 kHz WAV, peak −1.00 dBFS and true peak −0.90 dBTP, no export warnings. Copied to `/storage/emulated/0/Download/b21-xy-sweep.wav` and opened with `termux-open`. The demo's modulation block drives an XY control, then Acid cutoff and a master Pro EQ band.

Ignored browser evidence and demo source/sidecar are in `tools/b21/artifacts/`; commands are in `README.md` beside this report.

## Scope and remaining checks

The user's reported original song/cable was not available and is not reproduced here. The user's listening confirmation, touch takeover in a real recorded ride, and a long production session remain unverified. Render-cursor lead is a display limitation. The initial browser run used one EQ; this change does not establish new maximum-load or DSP CPU limits.

Files beyond the named WIP paths: `applied.ts` (display hook); `parts/ParamControl.tsx`, `FxControls.tsx`, `ProEqEditor.tsx` (base gestures/read-back); `bridge-verbs.ts`, `bridge-handler.ts`, `bridge-host.ts` (the actual bridge seam); bridge/parity/audio-session tests; `tools/b21/*` (repeatable checks and demo); `HANDOFF.md`, `LABS.md` (required status/findings). No schema, command, validator or engine implementation files were changed.

Pro Filter and export remain the next tasks in the implementation brief. Emergent insights: none beyond the synchronization finding recorded in LABS.
