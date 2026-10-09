# B21 verification

The page sends parameter bases and control/macro values to the engine. Cabled knob rings and Pro EQ handles follow engine read-back; the knob itself edits its saved base. Surface controls and XY dots follow engine node values. Read-back is from the render cursor and can lead audible playback by the buffered audio.

Run heavy checks separately, under the phone lock:

```sh
flock /root/projects/.heavy.lock npm run typecheck
flock /root/projects/.heavy.lock npm run build
flock /root/projects/.heavy.lock npm test
flock /root/projects/.heavy.lock npm run studio -- licence-audit --profile sellable
flock /root/projects/.heavy.lock node --import tsx tools/b21/audition.ts
```

Focused synchronization checks:

```sh
flock /root/projects/.heavy.lock npm test -- apps/web/src/pages/Synth/audio-sync.test.ts apps/web/src/pages/Synth/enginenodes.test.ts apps/web/src/pages/Synth/sync.test.ts apps/server/test/bridge.test.ts
```

With no build, tests or other server running, start a disposable server:

```sh
STUDIO_DATA=/tmp/creation-studio-b21-check STUDIO_DAILY_USD=0 STUDIO_DEV_BRIDGE=1 npm start
```

In another shell:

```sh
B21_DISPOSABLE=1 node tools/b21/check-browser.mjs
```

The check uses Chrome at 412 × 900: Acid slider cutoff, undo/redo, base-knob editing under a cable, and an XY-driven Pro EQ handle. It records actual audio observation, underruns and page errors. Wake-lock refusal in headless Chrome is expected.

`artifacts/` is ignored and never committed. The demo places a modulation block driving a control, which drives Acid cutoff and a Pro EQ band through the connections table. The main WAV is `artifacts/audition/b21-xy-sweep.wav`; the source song and export sidecar stay beside it.

The dev bridge accepts `engine.applied {key, param}` and returns `{value}` or `{value:null}` when unavailable. Unit keys include `acid1/inst`, `bass/proeq`, and `@node` with parameter `control:<id>[/y]` or `macro:<channel>/<id>`.
