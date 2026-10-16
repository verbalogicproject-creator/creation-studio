# VST development workflow: from a studio module to a plugin in FL Studio

*2026-10-16. Written from the first plugin, Psy Bass (`../psy-bass`), which loads in FL Studio 2026 on Windows 11 with the studio's own face. Use it for the next instrument or effect. Each step says how to check it; each gotcha says what happened and the fix that is already in the Psy Bass repo.*

## The idea in one paragraph

A studio module is a Faust `.dsp` plus a descriptor (parameters, ranges, defaults), factory Sounds and a React face. A plugin keeps all four and adds only what a host needs: a C++ voice host around the Faust class, a CLAP plugin, a VST3 wrapper (clap-wrapper, no JUCE), and a webview that shows the **same** face over a small message protocol. The studio stays the source of truth: the DSP, the descriptor, the Sounds and the face are built in creation-studio and copied (vendored) into the plugin repo with the commit they came from. Parity tests prove the plugin sounds bit-identical to the studio.

```text
creation-studio                          plugin repo (../<name>, Apache-2.0, its own git)
───────────────                          ───────────────────────────────────────────────
dsp/<id>.dsp ──faust -lang cpp──────────▶ standalone/gen/<id>.cpp (one voice, class mydsp)
descriptor.json, sounds/*.json ─copy────▶ source/…  (SOURCES.md records the commit)
                                          engine/  voice host (voices, MIDI, tempo)
                                          plugin/src/clap_plugin.cpp (CLAP: params, state, audio, gui)
                                          clap-wrapper ──▶ VST3 (Linux .so, Windows .vst3)
plugin-ui face ──npm run build:vst──────▶ plugin/ui/<id>.html (one self-contained file,
                                          embedded in the binary; choc WebView2 shows it)
dsp-module.wasm ─────────────────────────▶ standalone/parity: C++ vs wasm, null test
```

## Before you start: pick the module

- **Good first plugins:** a module whose sound lives in its Faust file (an instrument voice or an effect). Check the descriptor's licence: GPL modules cannot ship (CLAUDE.md, Licences). Faust library code is often STK-4.3 (MIT-style); record it.
- **Read its host contract first.** The `.dsp` is usually one voice; the studio's engine (`packages/synth/src/engine/core.ts`) allocates voices, handles MIDI, slides, retrigger and tempo. Write that down as `host-contract.md` in the plugin repo, with the engine line numbers it quotes (Psy Bass: `host-contract.md`). A plugin that skips it will not sound like the studio.
- **Freeze the parameter list.** A descriptor parameter name is the plugin's automation ID (CLAUDE.md rule). Once the plugin ships, never rename one; add new ones at the end, through descriptor versioning. Decide which parameters are hidden (written by the host or the notes, never knobs: Psy Bass hides `bpm`, `freq`, `gain`, `gate`, `retrig`).

## The pipeline

### 1. Snapshot the sources (plugin repo)

Create the repo beside the studio (`~/Desktop/codex/my_project/<name>`), Apache-2.0, `LICENSE`, `NOTICE`, SPDX headers on our files. Copy under `source/` the `.dsp`, the descriptor and `dsp-meta.json`, `dsp-module.wasm` (for parity), the factory Sounds, and the face sources for reference. `SOURCES.md` lists every file with the studio commit. Do not edit copied files (Psy Bass changed only a licence header on the `.dsp`).
*Check:* `SOURCES.md` covers every file under `source/`.

### 2. Generate the C++ voice

```text
faust -lang cpp -cn mydsp -single -ftz 2 -o standalone/gen/<id>.cpp source/packages/synth-dsp/dsp/<id>.dsp
```
Use the same Faust version as the studio's build (2.89.2 at the time). `@grame/faustwasm` cannot emit C++; build the Faust compiler from its version commit and install it to `~/.local` (`standalone/README.md` has the exact commands). Vendor the four architecture headers into `standalone/third_party/faust/` (LGPL-2.1+ with the architecture exception; never edit them).
*Check:* the file compiles; its header says the Faust version.

### 3. The voice host (`engine/`)

N instances of `mydsp`, summed, with the studio's voice rules from the host contract: voice pick order, note-on and note-off, slides (`retrig`), velocity → `gain`, tempo → `bpm`. Write parameters by **name** (look them up through `buildUserInterface`); wasm parameter indexes are byte offsets and C++ zone order differs, so never hard-code an index.
*Check:* the standalone renderer plays a pattern JSON to a WAV (`standalone/src/render.cpp`).

### 4. Parity: prove it sounds like the studio

Render the same patterns through the C++ host and through the shipped `dsp-module.wasm` (`standalone/parity/render-wasm.mjs`), subtract, and require a peak null below `1e-3` and a signal peak above `1e-2`. Psy Bass nulls to 0 or 1.2e-7 on five patterns (rolling, slides, two tempos, voice stealing).
```text
node standalone/parity/check.mjs
./build/plugin/<id>-clap-parity "build/plugins/<Name>.clap" .
```
The second check renders through the built CLAP in 96-frame chunks, so host-side bugs show up too. **Run both after every DSP or host change.**

### 5. The CLAP plugin (`plugin/src/clap_plugin.cpp`)

Extensions: `params` (the frozen names, CLAP ids, ranges, defaults, stepped flags), `state` (a versioned little-endian blob: magic, count, id + float bits), `note-ports`, `audio-ports`, `gui`, `timer-support`. Host-only parameters go after the DSP ones with high ids (Psy Bass: Overlap slides 1000, Sound 1001: a factory Sound loader).
Rules:
- **Never touch the DSP from the UI thread.** The face's changes go through a lock-free single-producer queue (`plugin/src/ui_queue.hpp`) drained in `process`/`flush`.
- **No locks or allocation in `process`.**
- **After `state.load`, call `host->params->rescan(CLAP_PARAM_RESCAN_VALUES)`**, or the host and the face show stale values.
- **Defaults for a fresh instance** can differ from the Faust default when the studio template does (Psy Bass turns `sync` on); write them in `init`, not in the `.dsp`.
- Velocity is what the host sends; an accent is velocity 127.

### 6. VST3 through clap-wrapper

`make_clapfirst_plugins(... PLUGIN_FORMATS CLAP VST3)` in `plugin/CMakeLists.txt` builds both from one implementation. The wrapper turns the CLAP `gui` extension into a VST3 `IPlugView`. Keep the CMake fixes (below) when you copy the file.

### 7. The face (studio side)

The face is the studio's own React face over the `ParamBridge` (`packages/plugin-ui/src/bridge.ts`). A plugin build swaps the bridge for the webview adapter `createWebviewBridge(spec, host, ready)` (`packages/plugin-ui/src/vst/webview.ts`):
- parameters by **name**, plain values in their own units, never normalised;
- `begin`/`set`/`commit`/`cancel` map to `pb_begin`/`pb_set`/`pb_end`; the base value stays unchanged until commit, so `cancel` can restore it;
- hidden parameters are never sent; Sounds are the host's presets (`pb_sound`); A/B is local; audition goes through `pb_note` (0..127);
- `host: "vst"` hides the patch-bay ports and the applied-value patina.

Add an entry file like `packages/plugin-ui/vst/psybass.tsx` (it inlines the descriptor at build time) and build one self-contained HTML file (React, the face, the kit, CSS and fonts inlined, no network):
```text
npm run -w packages/plugin-ui build:vst      # writes packages/plugin-ui/vst/out/<id>.html (git-ignored)
```
The file's `<meta name="pb-face">` records the protocol and the studio commit. The contract is `docs/design/plugin-webview-protocol.md`; it is binding on both sides.
*Check:* `packages/plugin-ui/test/webview-bridge.test.ts` passes; open the HTML in Chromium with a fake `pb_*` host (`~/pw/vst-face.mjs`, `vst-face-size.mjs`) and measure the face's real size.

### 8. The webview (plugin side)

Vendor choc (`third_party/choc/`, ISC; pin the commit; its Windows header embeds Microsoft's WebView2 loader, whose notice goes in `NOTICE`). `plugin/src/face.cpp`:
- `gui.create`/`set_parent`: a choc `WebView` as a child of the host's HWND; `can_resize` false in v1; `get_size` = face size × scale.
- Bind the six functions `pb_ready`, `pb_begin`, `pb_set`, `pb_end`, `pb_sound`, `pb_note`; `pb_ready` returns the parameter list (name, id, min, max, default, stepped, hidden, enum), the values, the Sounds, the current Sound, bpm and the sample rate.
- A 30 ms host timer (`timer-support`; clap-wrapper allows 30 ms or slower) diffs the parameter values and pushes `window.__pb.values({…})`, `window.__pb.transport({bpm, playing})` and `window.__pb.sound(i)`.
- The HTML is embedded at build time (`plugin/cmake/embed-html.cjs` → `face_html.cpp`): no files beside the plugin, no network. Copy the studio's bundle to `plugin/ui/<id>.html`; until it exists the build embeds `plugin/ui/stub.html` (a slider per parameter), which keeps the path testable.
- Scale with `document.documentElement.style.zoom` = the window's CSS width / the face width, refitted on resize (see the DPI gotcha).
*Check:* the stub shows in the host; then the real face.

### 9. Build

```text
# Linux (CLAP + VST3 .so)
cmake -S . -B build && cmake --build build -j
# Windows VST3, cross-built on Linux with a user-space llvm-mingw (UCRT)
cmake -S . -B build-win -DCMAKE_TOOLCHAIN_FILE=plugin/cmake/mingw-llvm.cmake
cmake --build build-win -j --target <id>_vst3
```
llvm-mingw lives in `~/.local/opt/llvm-mingw-20261006-ucrt-ubuntu-22.04-x86_64` (or `LLVM_MINGW`); no sudo, no system MinGW. The Windows configure downloads the VST3 SDK into the build directory.
*Check:* `file "build-win/plugins/<Name>.vst3"` says `PE32+ … DLL`; `llvm-nm -g` lists `GetPluginFactory` and `clap_entry`; the imports are only system and UCRT DLLs (no `libc++.dll`, no `libunwind.dll`).

### 10. Validate (no Windows machine needed)

```text
plugin/validate-win.sh        # Steinberg's validator, cross-built once, run under Wine
```
Psy Bass: 46 passed, 1 failed. The failure is deliberate: the plugin refuses to activate above 384 kHz, and the validator's last Process Format rate is 1,234,567.8 Hz. Any other failure is real.

### 11. Package and install

The host wants the bundle layout:
```text
<Name>.vst3/Contents/x86_64-win/<Name>.vst3        ← the DLL
```
Zip that folder (`~/Downloads/<Name>-VST3-win64.zip`) and unzip it to `C:\Program Files\Common Files\VST3\` on Windows. On Linux: the `.clap` to `~/.clap/`, the `.vst3` directory to `~/.vst3/`.

### 12. Check in the host (Windows 11; a VM works)

Under Wine the plugin loads and validates, but **WebView2 never paints** (see gotchas), so the face is checked on real Windows: a Windows 11 VM (qemu/KVM, 6 GB, user networking: the VM reaches this PC at `10.0.2.2`) with FL Studio installed in it is enough. In FL Studio, rescan plugins, then:
1. The window opens at the face's size and shows the full face (not white, not the stub).
2. Move a knob: FL's automation follows (one undo step per gesture).
3. Automate a knob in FL: the face follows.
4. Pick a factory Sound: every value changes and the face shows it.
5. Play the face's key strip: notes sound.
6. Change FL's tempo: tempo-locked views follow (Psy Bass's envelope glass).
7. Save the project, reopen it: the values come back, and the face shows them.
8. The window fits the screen at the user's display scale.

## Gotchas we hit (each fix is in the Psy Bass repo)

| Symptom | Cause | Fix |
|---|---|---|
| FL Studio finds the plugin but cannot load it | The DLL imported `libc++.dll` and `libunwind.dll`, which Windows does not have | Link the C++ runtime statically: `-static` in `plugin/cmake/mingw-llvm.cmake` (87eec88) |
| choc's WebView header fails to compile with MinGW (`LoadLibraryA` clash) | choc declares its own Win32 functions unless `_WINDOWS_` is defined | `#include <windows.h>` first, then `#ifndef _WINDOWS_ #define _WINDOWS_ #endif`, then choc (`plugin/src/face.hpp`) |
| The file is named `libPsy Bass.vst3` | MinGW's default module prefix | `PREFIX ""`, `OUTPUT_NAME`, `SUFFIX ".vst3"` in `plugin/CMakeLists.txt` |
| `std::terminate` undeclared in the VST3 SDK | Clang does not pull `<exception>` into `threadchecker_win32.cpp` | `-include exception` on `base-sdk-vst3` |
| `R_X86_64_PC32` relocation errors on Linux | The wrapper's static libs are not PIC | `POSITION_INDEPENDENT_CODE ON` on the wrapper targets |
| The validator does not build for Windows | The SDK detects its platform before the toolchain loads; needs Unix Makefiles, `-municode`, `SMTG_RUN_VST_VALIDATOR=OFF` | `plugin/validate-win.sh` patches the detection in the build directory and passes the flags |
| `validator.exe` exits 53 with an empty log under Wine | The validator itself imports the mingw C++ runtime | Copy `libc++.dll` and `libunwind.dll` beside `validator.exe` (the plugin does not need them) |
| The face window is blank white (or black) in FL under Wine | WebView2 starts and runs JavaScript, but Wine's presentation path never shows its frames; no browser flag fixed it (nine variants tested, 2026-10-16) | Check the face on real Windows (a VM). Not a plugin bug |
| The face is drawn too big for its window on a 125–150 % display | WebView2 already maps CSS pixels to the monitor's DPI; zooming by the host's scale as well scales twice | Zoom = window CSS width / face width, refitted on resize (`plugin/src/face.cpp` `scaleScript`) |
| A stray scrollbar at some scales | `transform: scale()` does not change layout | Use `zoom` (the protocol), not `transform` |
| The face bundle is 6.9 MB instead of ~600 KB | `String.replace` with a string replacement expanded `$&` patterns inside inlined code | Use function replacers in `packages/plugin-ui/scripts/build-vst.mjs` |
| The bundle has extra chunk files | The bundler split code | `codeSplitting: false`: one file only |
| The face is cut off | The spec's mockup said 960×600; the real face measured 960×928.75 | Measure the face in Chromium (`~/pw/vst-face-size.mjs`) before setting the window size |
| Displays go stale after reopening a project | No rescan after `state.load` | `params->rescan(CLAP_PARAM_RESCAN_VALUES)` |
| A cancelled drag leaves a changed value | The bridge moved its base before commit | The base stays until commit; `cancel` sets it back and ends the gesture |
| FL's piano-roll slide and portamento do nothing | FL does not pass those flags to a third-party VST | A host parameter (Psy Bass: Overlap slides) for mono 303 lines; off for chords |
| The plugin sounds right in one long render but wrong in a host | Host-side bugs (events between blocks, parameter timing) only show with small blocks | The CLAP parity harness renders in 96-frame chunks, like a host |

## Licences (record them before the first build that leaves the PC)

- Our code: Apache-2.0, SPDX headers, `NOTICE`.
- Faust-generated C++ keeps Faust's own header; Faust library parts in the `.dsp` may be STK-4.3 (record which); the architecture headers are LGPL-2.1+ with the exception (unmodified).
- clap and clap-wrapper: MIT; the VST3 SDK: its own licence (keep `vst3sdk-LICENSE.txt`).
- choc: ISC (pinned commit in `NOTICE`); its embedded WebView2 loader: Microsoft's BSD-style notice.
- The face bundle: React, React DOM and zod (MIT); the Barlow fonts (SIL OFL 1.1, via @fontsource).

## The new-plugin checklist

1. The module is permissive; its parameter names are final; hidden parameters chosen.
2. Plugin repo created (Apache-2.0, NOTICE, SOURCES.md with the studio commit).
3. `host-contract.md` written from the studio engine.
4. C++ generated with the studio's Faust version; architecture headers vendored.
5. Voice host + standalone renderer; **parity passes** (wasm and CLAP chunks).
6. CLAP: params by name, state with a version, rescan after load, fresh-instance defaults, UI queue, no locks in `process`.
7. clap-wrapper VST3; the CMake fixes copied.
8. Face entry in `packages/plugin-ui/vst/`; `build:vst`; bridge test; the real face size measured.
9. choc webview, the six `pb_*` bindings, the 30 ms push timer, zoom fitted to the window; the HTML embedded.
10. Linux and Windows builds; imports checked; `validate-win.sh` passes (only the known refusal).
11. Packaged as the bundle layout; installed in a Windows VM; the eight host checks pass.
12. Licences recorded; `REPORT.md` updated with what ran and its exit codes.

## Where things are

| What | Where |
|---|---|
| The first plugin, its notes and checks | `../psy-bass` (`CONTEXT.md` first, then `host-contract.md`, `plugin/README.md`, `REPORT.md`) |
| The face protocol | `docs/design/plugin-webview-protocol.md` |
| The plugin family design (one web editor everywhere, the PF track) | `docs/design/plugin-spec.md` |
| The webview adapter and the bundle build | `packages/plugin-ui/src/vst/webview.ts`, `packages/plugin-ui/vst/`, `packages/plugin-ui/scripts/build-vst.mjs` |
| Browser checks of the face bundle | `~/pw/vst-face.mjs`, `~/pw/vst-face-size.mjs` |
| The WebView2-under-Wine probe | LABS-style notes in `docs/design/plugin-webview-protocol.md` (Status) |
