# @creation-studio/plugin-ui

The plugin family: one web editor per module, used in the studio's desk today and planned for a CLAP/VST3 webview (PF-E). A face never imports `apps/web`. It talks only to **ParamBridge v1** (`src/bridge.ts`), so the same face can run inside a plugin host later.

## Parts

| Path | What |
|---|---|
| `src/layouts/` | Each module's panel layout as pure data (plates, groups, hidden params). A new descriptor parameter needs a place here, or it lands on a "More" plate and the gates fail |
| `src/bridge.ts` | ParamBridge v1: values, gestures (begin/set/commit = one undo step), audition, pattern context, actions, presets, the parameter menu |
| `src/kit/` | The shared controls: knobs, segments, latches, glass, spectrum, envelope graph, step lane, key strip, `ParamMenu`, and `sag.ts` (the SAG id grammar for every control) |
| `src/faces.tsx`, `src/manifest.ts` | AutoFace for any module, plus the manifest of hand-made faces |
| `src/proeq/`, `src/profilter/`, `src/procomp/`, `src/instruments/<id>/` | Hand-made faces: Pro EQ, Pro Filter, Pro Compressor; Psy Bass, Acid, FM, Lite Synth, Kick, Drum Kit, Wavetable, Psy FX, Perc |
| `src/gates.ts` | The no-loose-ends gates: every parameter placed, every face listed, no stray control |

## May import

React, `@creation-studio/synth` (specs, addresses, convert), `@creation-studio/synth-dsp` (shared equation tables). Never `apps/*`.

## Tests

`npx vitest run packages/plugin-ui`. Parameter names are plugin parameter IDs: never rename one once a plugin ships (descriptor versioning instead).
