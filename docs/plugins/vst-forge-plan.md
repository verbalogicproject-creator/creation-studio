# vst-forge: a local workshop for planning and building audio plugins (plan, 2026-10-16)

*For the build after DAW Wave 2b. Written from: the Psy Bass plugin (`../psy-bass`, working in FL Studio on Windows 11), `docs/plugins/VST-DEV-workflow.md`, a map of what Creation Studio would have to give up, and three web research passes (build/test/release, plugin quality and UI, alternatives). Sources at the end.*

> **Superseded in part (2026-10-18):** the source of truth is now `VST-FORGE-SOT.md`. The user chose **shared module packages** (option B): the forge and the studio consume the same module packages; nothing is copied with commit stamps. The research, gates and sources below still hold.

## The user's decisions (2026-10-16)

| Decision | Choice |
|---|---|
| Shape | **One repo, many plugins** (`~/Desktop/codex/my_project/vst-forge`, Apache-2.0): shared template, tools, face kit and harness; `plugins/<name>/` each |
| Source of truth for shared parts | **Creation Studio stays upstream** for the face kit, the descriptor format and the Faust libraries; the forge copies them with commit stamps (`SOURCES.md`), as psy-bass does |
| Psy Bass | **Becomes the first plugin in the forge** (`plugins/psybass`), and proves the template rebuilds it bit-identically |
| When | **Planned now, built after Wave 2b**, after this research |

## Verdict from the research: keep the stack, align it with the standards

Our chain (Faust → our C++ voice host → CLAP → clap-wrapper → VST3, a React face in choc's WebView2) is now the mainstream permissive route, not an oddity:
- **The VST3 SDK is MIT since 3.8 (Oct 2025)**; clap-wrapper is MIT; choc is ISC. Nothing in the chain is GPL.
- An independent shop ships the same shape in production (NovoNotes' WRAC template: wry webview + CLAP + clap-wrapper, May 2026, their claim of 15k+ users).
- **Alternatives judged and not taken:** JUCE 8 (good WebView support, but AGPL or a paid licence with a revenue cap, and no gain over what we have); Cmajor (GPL or commercial, no release since Sept 2024, its backer Native Instruments in insolvency in 2026); nih-plug (Rust, maintenance mode, VST3 bindings still GPL in its README); HISE (GPL + JUCE); RNBO (proprietary, needs Max); Elementary (would replace Faust); iPlug2 and DPF (permissive and capable, but they overlap what we built; DPF's web UI branch is unconfirmed); native GPU UIs like Visage (we would write every face twice).
- **Faust's own exporters** (`faust2clap` now in Faust, `faust2juce`, `faust2lv2`) give no custom web face, no own voice rules and no preset model; our host covers exactly those gaps. Worth borrowing: faust2clap's **parameter identity by address** (survives DSP changes) and its hot-reload idea for development.

**Two standards to move toward:**
1. **`clap.webview` (draft extension, CLAP ≥ 1.2.7):** the plugin gives the host a URI and resources; the UI and the plugin exchange messages through `postMessage`. It is almost exactly our protocol v1. Align our protocol's shape with it (keep our choc window as the fallback until hosts and clap-wrapper's VST3 path support it).
2. **WCLAP / WebCLAP (CLAP compiled to wasm32):** the same CLAP binary interface in a browser. Our C++ host (voices, MIDI, slides) could then run unchanged in the browser harness, and later in the studio, instead of being written twice. A draft, but the biggest structural win; prove it with a spike.

## What the forge holds

```text
vst-forge/
  dsp/lib/             our Faust libraries (fm, mfilter, dyn, xover, modfx, vowel, drive, driveos, truepeak, psyfx; binaural with its HRIR licence)
  tools/               build (.dsp → wasm + descriptor), facts (parameters, ports, import allow-list), licence gate, measure (CPU per voice),
                       audition (renders, LUFS, click/jump metric, spectrum), analysis dsp.ts, wav.ts, gen-catalog, parity, new-plugin
  faces/               the kit, ParamBridge core (split from the studio's bridge.ts), AutoFace, the webview adapter, build-vst (any plugin)
  harness/             the browser dev page: play a .dsp (keys/MIDI), its face live, spectrum and meters, A/B against the last build
  template/            the C++ plugin template: instrument host (voices) and effect host (audio in, latency, tail, bypass), CLAP extensions,
                       clap-wrapper VST3 (+ standalone), choc webview, UI queue, state with version + migrations, CMake, llvm-mingw toolchain
  plugins/<name>/      .dsp, descriptor, Sounds, face entry, host-contract.md, parity patterns, golden renders, REPORT.md
  ci/                  validators, goldens, packaging (scripts that run locally; GitHub Actions later)
  vm/                  the Windows 11 test VM recipe
  docs/                the workflow, the webview protocol, the plugin design system, the planning brief template, the gotchas
```

**From Creation Studio** (copied, stamped): `schema/spec.ts` (no imports), `core/wav.ts`, `analysis/src/dsp.ts`, the `synth-dsp` build/facts/licence/measure/audition scripts and libs (small shims: copy `FAUST_MATH`, a one-module runner instead of `EngineCore`, drop `native.ts`, re-root output paths), the `plugin-ui` kit, AutoFace, manifest, gates and webview adapter (split `bridge.ts`: leave Psy FX, Wavetable, Chain Canvas and Oracle code behind), the runtime one-module engine (`runtime/engine.js`) for the harness. **Never:** the song model, commands, the desk, the server, AI, MCP. `runtime/faust-wam.js` is LGPL-3.0: harness only, never shipped.

## Quality gates (every plugin, every build)

| Gate | Tool | Why |
|---|---|---|
| CLAP conformance + fuzz | **clap-validator** `validate` + a time-boxed `fuzz` | The only automated CLAP checker; crashes, hangs, spec breaks |
| VST3 conformance | **Steinberg validator** (SDK 3.8, MIT), under Wine | Already in use; one known refusal above 384 kHz |
| Host-like stress | **pluginval** strictness 5–10 on the VST3 (Windows build, VM or Wine) | Parameter fuzzing, repeated state restores; 2.0 adds JUnit/JSON and reference-WAV tests |
| Sound identity | **Parity** (C++ vs the shipped wasm) and **golden renders** at 44.1/48/96/192 kHz, null below about −100 dBFS | DSP drift between Faust builds; sample-rate dependence |
| Audio quality | **Aliasing sweep** (a rising sine, fold-back energy) and a **zipper/click test** under automation ramps | Measured quality claims; fixes with `aa.lib` (ADAA) and `si.smoo`/`si.polySmooth` |
| Parameter identity | **A frozen parameter-ID registry** with a check that fails on a rename or reuse | Automation and presets break otherwise |
| Licences | The Faust licence gate (per-function `declare license`), NOTICE completeness | No GPL in shipped binaries |
| CPU | `measure` per voice and **faustbench** over `-ftz 2`, `-vec`/`-vs`, `-double` | Measured CPU instead of guesses |

## The template: what improves on psy-bass (from the research)

- **WebView2 user-data folder:** a custom, vendor-unique folder under `%LOCALAPPDATA%\<Vendor>\WebView2` (the default goes next to the host's .exe, often in Program Files: Access Denied or a blank editor), one cached environment per process, so instances share one browser process.
- **Keyboard:** `AllowHostInputProcessing` (WebView2 1.0.1901+), so the space bar reaches FL Studio's transport; handle Tab and Esc deliberately.
- **Create the WebView only while the editor is open**; never `evaluateJavascript` before the first page load (multi-instance project loads froze in JUCE 8 for this).
- **DPI:** implement `gui.set_scale` honestly, Per-Monitor V2 awareness and `SetRasterizationScale`/`BoundsMode`; test FL Studio with "DPI aware" on and off, REAPER and Bitwig at 125/150 %.
- **The WebView2 runtime:** check for it at install (`GetAvailableCoreWebView2BrowserVersionString`), bundle the bootstrapper for Windows 10 machines without it.
- **Effects:** latency changes only in `activate` (else `request_restart`), tail reporting, `CLAP_PARAM_IS_BYPASS` with a CPU-free bypass, sidechain and mono/stereo bus configs.
- **State:** a version field and a parameter-migration table (CLAP has no ID remap); VST3 `setComponentState` so the controller shows restored values (clap-wrapper 0.16 syncs values after a state load).
- **Presets:** CLAP `preset-load/2` and the preset-discovery factory, so hosts' browsers list the factory Sounds; VST3 `.vstpreset` later.
- **clap-wrapper 0.16** pinned, `make_clapfirst_plugins` everywhere: CLAP, VST3 and a standalone app from one call (AU/AAX when macOS comes).

## Release (later, when a plugin leaves this PC)

- **Signing from Linux with jsign** (signs `.vst3`/`.clap` DLLs and installers). Azure Artifact Signing is about $10/month but is open only to businesses in the US, Canada, EU and UK, and individuals in the US and Canada: check eligibility; else a classic OV certificate.
- **An Inno Setup template** installing the `.vst3` and `.clap` into Common Files.
- **macOS later:** a Mac runner for the build (cross-building plugins from Linux is unproven); signing and notarising can run on Linux with rcodesign. **Windows on ARM later:** x64 plugins keep working in Arm64EC hosts; an Arm64EC build when hosts move.

## The planning side (the "from scratch" workflow)

A plugin starts as a **plugin brief** (`docs/brief-template.md`): the sound or job in one sentence, references (by sound, never an artist's name in a prompt), instrument or effect, voices, the parameter list with names frozen at first ship, hidden parameters, the face sketch (an AutoFace first, a hand-made face when it earns it), CPU budget, licence check, the parity patterns and the golden-render set. Then: `tools/new-plugin <name> --kind instrument|effect` scaffolds the folder; the harness plays it from the first build; the gates run on every build; the VM check closes it. A small `/plugin-planner` skill (like `/cs-co-planner`, scoped to one plugin) runs the brief as rounds.

## Build plan (after Wave 2b): spikes first, then three lanes

**Spikes (one day each, run first; each proves one thing):**
1. **WCLAP:** the Psy Bass C++ host + Faust C++ builds to wasm32, loads in Signalsmith's browser host, plays; CPU against today's Faust wasm. Decides whether the harness runs the real host (one code path) or the one-module engine.
2. **`clap.webview`:** our face driven through the draft extension's URI and messages; whether clap-wrapper's VST3 in FL Studio passes it through, or we keep our choc window.
3. **WebView2 cost in FL Studio:** 1, 8 and 16 instances with the editor open and closed; RSS, process count, open time; with and without a shared environment.
4. **pluginval + clap-validator** on the Psy Bass builds: what they catch that the Steinberg validator does not.

**Lanes (sized after the spikes):**
- **F1 tools + template:** the repo, the copied tools with shims, the generic CLAP template (instrument and effect hosts, versioned state, the WebView2 fixes), gen-catalog with `enum`/`stepped` in the descriptor, the gates as local scripts; Psy Bass moved in and parity-identical.
- **F2 faces + harness:** the kit and ParamBridge core extracted, `build-vst` for any plugin, the browser harness (play, face, spectrum, A/B against the last build).
- **F3 docs + planning:** the workflow (from `VST-DEV-workflow.md`), the brief template, `/plugin-planner`, the VM recipe, the release notes.
- **Proof:** a first new plugin made from scratch with the forge (an effect, to exercise the effect host: for example the Drive or the multiband from the studio, both Faust and permissive).

## Open questions for the user

- The vendor name for the WebView2 folder and the plugin IDs (`studio.synth.*` today).
- Whether the first new plugin is an effect (recommended, it tests the second host mode) or another instrument.
- Whether to sign anything soon (decides when the release work starts).

## Sources

clap-wrapper and its CMake API: https://github.com/free-audio/clap-wrapper, https://github.com/free-audio/clap-wrapper/blob/main/cmake/make_clapfirst.cmake, missing features in VST3: https://github.com/free-audio/clap-wrapper/wiki/Wrapper-Missing-Features · CLAP changelog and extensions (params, latency, tail, preset-load, webview draft): https://github.com/free-audio/clap · WebCLAP: https://github.com/WebCLAP, https://github.com/Signalsmith-Audio/wasm-clap-browserhost · VST3 SDK under MIT: https://sonicstate.com/news/2025/10/30/vst-3-now-available-under-mit-license · clap-validator: https://github.com/free-audio/clap-validator · pluginval: https://github.com/tracktion/pluginval/releases · WebView2 user-data folder and distribution: https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/user-data-folder, https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/distribution · AllowHostInputProcessing: https://weblog.west-wind.com/posts/2025/Aug/20/Using-the-new-WebView2-AllowHostInputProcessing-Keyboard-Mapping-Feature · webview-gui (choc-based plugin adapter): https://github.com/geraintluff/webview-gui · faust2clap: https://arxiv.org/abs/2606.13193 · Faust options and libraries: https://faustdoc.grame.fr/manual/options, https://faustlibraries.grame.fr/libs/aanl/ · JUCE 8 licence: https://forum.juce.com/t/amendments-to-the-juce-end-user-licence-agreement-for-juce-8/61265 · Cmajor: https://github.com/cmajor-lang/cmajor/releases · nih-plug: https://github.com/robbert-vdh/nih-plug · WRAC template: https://www.kvraudio.com/forum/viewtopic.php?p=9249981 · jsign: https://github.com/ebourg/jsign · Azure Artifact Signing eligibility: https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options · rcodesign: https://gregoryszorc.com/docs/apple-codesign/main/ · FL Studio CLAP support: https://www.image-line.com/fl-studio-learning/fl-studio-online-manual/html/plugins_supported.htm
