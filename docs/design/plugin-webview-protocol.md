# The plugin webview protocol (v1, 2026-10-15)

How a plugin face (the same React face the studio shows) talks to a CLAP/VST3 plugin through a webview. The face sees only the
`ParamBridge` (`packages/plugin-ui/src/bridge.ts`); a VST adapter implements that bridge over the messages below. First user:
the Psy Bass plugin (`../psy-bass`), with choc's WebView (ISC; compiles with llvm-mingw, checked 2026-10-15) on Edge WebView2.

## Ownership

- **The face and the adapter** live in creation-studio `packages/plugin-ui` (one web editor everywhere, the PF track). A `vst`
  build makes **one self-contained HTML file** per plugin: React, the face, the kit, the CSS and the Barlow fonts inlined,
  no network. The plugin repo vendors that file (`plugin/ui/<plugin>.html`) with the studio commit it came from.
- **The C++ side** (CLAP `gui` extension, the webview, the message pump) lives in the plugin repo.

## Names, not indexes

Parameters are addressed by **name** (the descriptor's parameter name, which is also the automation ID and frozen once a
plugin ships). The plugin maps names to its CLAP ids. Values are **plain values in the parameter's own units** (Hz, s, dB, 0..1),
never normalised.

## JS → C++ (bound functions; each returns a promise)

| Call | Meaning |
|---|---|
| `pb_ready()` | The face loaded. Returns `{protocol: 1, plugin, version, params: [{name, id, min, max, default, stepped, hidden, enum?}], values: {name: value}, sounds: [{index, name}], sound, bpm, sampleRate}` |
| `pb_begin(name)` | A gesture starts on a parameter: the plugin emits `CLAP_EVENT_PARAM_GESTURE_BEGIN` (VST3 `beginEdit`) |
| `pb_set(name, value)` | A value during a gesture (or a single click): the plugin clamps it, stores it, queues the audio change, emits `CLAP_EVENT_PARAM_VALUE`, and asks the host to flush when it is not processing |
| `pb_end(name)` | The gesture ends (`GESTURE_END`, VST3 `endEdit`). One gesture = one host undo step / one automation stroke |
| `pb_sound(index)` | Load a factory Sound (the plugin's Sound parameter): all its values change and are pushed back |
| `pb_note(pitch, velocity, on)` | Audition from the face's key strip: a note on or off through a UI → audio queue (never a direct write to the DSP) |

A gesture is `pb_begin`, then any number of `pb_set`, then `pb_end`; `cancel` in the bridge is `pb_set` back to the start value, then `pb_end`.

## C++ → JS (pushed by evaluating script; at most every 30 ms)

| Push | Meaning |
|---|---|
| `window.__pb.values({name: value, …})` | Values that changed since the last push, whatever changed them (automation, a Sound, a state load, the face's own sets coming back) |
| `window.__pb.transport({bpm, playing})` | The host tempo (the face's tempo-locked envelope view reads `bpm`, which is a hidden parameter written by the host, never by the face) |
| `window.__pb.sound(index)` | The current factory Sound after a change |

## The adapter (studio side)

`createWebviewBridge(spec)` returns a `ParamBridge`:
- `host: "vst"` (the kit hides patch-bay ports and the applied-value patina under `.pf[data-host="vst"]`);
- `get` reads a local cache filled by `pb_ready` and `values` pushes; `begin`/`set`/`commit`/`cancel` map to the calls above;
- `presets`: list and apply map to the factory Sounds (`pb_sound`); A/B keeps two snapshots in the face's session and recalls one as a gesture; save, rename and remove are absent in v1 (the host's presets cover them);
- `capabilities: {audition: true, analysis: false, media: false, presets: true}`; `history` absent (undo is the host's).

## Sizes

**The Psy Bass face is 960×930** (measured 2026-10-15 in Chromium: 960×928.75; plugin-spec.md's 960×600 was an earlier mockup). The
plugin offers it at **75, 100, 125 and 150 %** (75 % fits a 1080p screen with the host's title bar); the webview scales the page as a whole
(the plugin sets `document.documentElement.style.zoom` to the scale after load). The plugin reports `can_resize: false` in v1 and answers
`get_size` with 960×930 times the chosen scale.

## Status (2026-10-16)

- **Studio side done:** `createWebviewBridge` (`packages/plugin-ui/src/vst/webview.ts`) with its tests, and `npm run build:vst` (one self-contained HTML of the Psy Bass face, 604 KB).
- **Plugin side** (`../psy-bass`): the face is embedded (commit `c613042`) and the plugin loads in FL Studio.
- **Under Wine** (`~/wine-fl`, patched Wine 11.19): WebView2 starts and runs JS but never paints (tested 2026-10-16), so the face has not been seen in the plugin yet. A Windows 11 VM is being set up for the real check.
