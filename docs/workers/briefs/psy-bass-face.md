# Brief: the Psy Bass plugin face (the C++ side: CLAP gui, a webview, the message bridge)

You work in `~/Desktop/codex/my_project/psy-bass/` (the Psy Bass CLAP + VST3 you built; it loads in FL Studio on Windows 11 and passes Steinberg's validator under Wine, 46/47, see `REPORT.md`). Today FL shows only its generic parameter list: **there is no editor**. Your job: give the plugin its face, the same web face the studio shows, inside a webview. Infer scope and act without asking; stop and report only on a real blocker.

## Decisions already made (the user, 2026-10-15)

- **The face's source of truth is the studio** (`~/Desktop/codex/my_project/creation-studio/packages/plugin-ui`). The studio's coordinator builds a self-contained HTML bundle of the face plus its bridge adapter; this repo **vendors that file** as `plugin/ui/psybass.html` with the studio commit it came from. Do not fork or rewrite the face here.
- **The full face** in v1: the glass (the envelope over one beat with drag handles, the filter line), every knob, voice 2, Lock to beat, the 12 factory Sounds in the preset strip, and the key strip auditioning notes. No preset save or A/B in v1 (the host's presets cover it).
- **A fresh instance starts with `sync` on** (the tempo-locked rolling envelope). Overlap slides stays off by default.
- **The webview is choc's** (`github.com/Tracktion/choc`, ISC; read its `LICENSE.md` yourself and record it): one header, Edge WebView2 on Windows with no SDK and no loader DLL. **Checked 2026-10-15:** `choc/gui/choc_WebView.h` + `choc_DesktopWindow.h` compile and link statically with this repo's llvm-mingw, provided `<windows.h>` is included first and `_WINDOWS_` is defined when MinGW did not define it (choc otherwise declares its own `LoadLibraryA` and clashes):
  ```cpp
  #include <windows.h>
  #ifndef _WINDOWS_
  #define _WINDOWS_ // MinGW: let choc use the real Win32 declarations
  #endif
  #include "choc/gui/choc_WebView.h"
  ```

## The contract

`creation-studio/docs/design/plugin-webview-protocol.md` (copy it into this repo as `plugin/webview-protocol.md` and treat it as binding): parameters by **name**, plain values in their own units; JS → C++ `pb_ready`, `pb_begin`, `pb_set`, `pb_end`, `pb_sound`, `pb_note`; C++ → JS `window.__pb.values`, `window.__pb.transport`, `window.__pb.sound`, pushed at most every 30 ms; a fixed 960×600 base at 100/125/150/200 %.

## The task (commit after each step; author Eyal Nof, the no-reply address already in this repo's git config)

1. **Vendor choc** into `third_party/choc/` (only the headers you need plus `LICENSE.md`), pinned to a commit; add it to `NOTICE`.
2. **The CLAP `gui` extension** in `plugin/src/`: `is_api_supported` (WIN32; X11 on Linux if choc supports it there, else Windows only and say so), `create`, `set_parent` (the host's HWND; the webview is a child window), `get_size`/`set_size` (960×600 times the scale; `can_resize` false in v1; `set_scale` picks the nearest of 100/125/150/200 %), `show`, `hide`, `destroy`. clap-wrapper turns this into a VST3 `IPlugView` (`third_party/clap-wrapper/src/detail/vst3/plugview.cpp`).
3. **The message pump:** the CLAP `timer-support` host extension (clap-wrapper allows 30 ms or slower) or the GUI's idle; it diffs the parameter atomics against the last push and calls `window.__pb.values(…)`, pushes `transport` when the host tempo changes, and `sound` after a Sound change.
4. **The bridge (C++ side):** bind the six `pb_*` functions. `pb_set` from the UI thread: clamp, store the atomic, push the change into a **lock-free single-producer queue** that `process`/`flush` drains into the DSP (never touch the DSP from the UI thread), emit `CLAP_EVENT_PARAM_VALUE` on the output events, and call `host->params->request_flush` when not processing. `pb_begin`/`pb_end` emit `PARAM_GESTURE_BEGIN/END`. `pb_note` goes through the same kind of queue as note on/off. `pb_ready` returns the parameter list (name, CLAP id, min, max, default, stepped, hidden, enum labels), current values, the Sounds, the current Sound, bpm and the sample rate.
5. **Fixes the face exposes:** after `state.load` call `host->params->rescan(CLAP_PARAM_RESCAN_VALUES)` (today it does not, so displays go stale); a fresh instance has `sync` = 1; the hidden `bpm` is only ever written from the host transport and pushed to the face as `transport`.
6. **The page:** until the studio's bundle arrives, ship a small `plugin/ui/stub.html` that implements the protocol visibly (lists the parameters, a slider per parameter doing begin/set/end, logs pushes) so the whole path is testable now. The plugin loads `plugin/ui/psybass.html` when it exists, else the stub, embedded into the binary at build time (no files beside the plugin; no network).
7. **Build and check:** the Linux CLAP/VST3 and the Windows VST3 build; `plugin/validate-win.sh` still passes (46/47, the one known refusal above 384 kHz); the existing parity check `node standalone/parity/check.mjs` still passes. Wine has no WebView2, so the window itself is checked by the user in FL Studio: say exactly what to look at.

## Non-negotiables

- Write only in `psy-bass/`. Creation Studio is read-only (you may read the protocol doc and the face sources).
- Never read or print `.env`, `~/.codex/auth.json`, `~/.ssh` or any key. No sudo. No spending. Network only to fetch choc (and its licence); say what you fetched.
- No remote, no push. Never rename a parameter: names are automation IDs.
- Never write to the DSP from the UI thread; never block the audio thread (no locks, no allocation in `process`).
- Licences: record choc's from its `LICENSE.md`; ours stays Apache-2.0 with SPDX headers.

## Report (print at the end and append to `REPORT.md`)

What you built per step, the commits, the build and check results with their exit codes, the licence you read for choc and its commit, what the user must check in FL Studio (open the plugin window, move a knob and see FL's automation follow, automate a knob in FL and see the face follow, pick a Sound, play the key strip, change FL's tempo and see the glass follow, reopen a saved project), and anything you could not do and why. Report only what you ran.
