# VST-FORGE-SOT: the source of truth for building VST3/CLAP instruments and effects from scratch

*2026-10-18. Written for a new session or another AI that starts this project cold. Read this file first and whole. It replaces the decision table in `vst-forge-plan.md` (that file keeps the research detail, gates and sources). If this file and another doc disagree, this file wins; if the code and this file disagree, check the code, then fix this file.*

---

## 1. The goal in one paragraph

**vst-forge** is a local workshop for planning, building, testing and shipping audio plugins (instruments and effects) as **VST3 and CLAP**, used first in **FL Studio on Windows 11**. It must work **without Creation Studio running or open**: an idea becomes a plugin through a brief, a Faust DSP, a C++ host, a web face and a set of gates. It is **one repo with many plugins** (`~/Desktop/codex/my_project/vst-forge`, Apache-2.0). Its first plugin is **Psy Bass**, which already works in FL Studio (`../psy-bass`) and must rebuild **bit-identically** from the forge's template.

## 2. The user's decisions (respect them; ask before changing one)

| # | Decision | Date |
|---|---|---|
| D1 | One repo, many plugins: shared template, tools, face kit and harness; one folder per plugin | 2026-10-16 |
| D2 | **Shared module packages, nothing copied (option B).** A module (DSP + descriptor + face + layout + Sounds + host contract + tests + licence + version) is one self-contained package. **Both** the forge and Creation Studio consume the same package; neither copies it. This replaces the 2026-10-16 "studio stays upstream, the forge copies with commit stamps" | **2026-10-18** |
| D3 | Psy Bass is the first plugin and proves the template (bit-identical parity) | 2026-10-16 |
| D4 | Keep the stack: Faust → our C++ voice host → CLAP → clap-wrapper → VST3, a React face in choc's WebView2. Move toward `clap.webview` and WCLAP | 2026-10-16 |
| D5 | **Faust first** for all sound math. Hand-written DSP only where Faust cannot (sample streaming, time-stretch) | 2026-10-13 |
| D6 | **Licences:** shipped code permissive only. GPL never in a shipped binary (separate helper processes or `*-gpl` packs only). Every module and asset records its licence | standing |
| D7 | **A parameter name is its plugin parameter ID.** Once a plugin ships, never rename or reuse one; change through descriptor versioning | standing |
| D8 | Real host checks happen in the **Windows 11 VM** with FL Studio. Wine is for building and validating only (WebView2 never paints there) | 2026-10-16 |
| D9 | Timing: build after the current DAW waves reach a stable point (Wave 3 is in flight on 2026-10-18; the shared-module work is the DAW's Wave 4 candidate, see §6) | 2026-10-18 |

## 3. My understanding (for the user to refine)

- You want to make **new** plugins from an idea, not only port studio modules, and to do it in a separate session or with another AI, without loading the DAW's context.
- You want each instrument/effect to be **standalone**: you edit or upgrade a module in one place, rebuild its VST, and the DAW picks up the new version **without anyone touching DAW code**. That is why D2 is "shared packages": the same unit is the DAW's module and the VST's source.
- Quality bar: sounds identical in the DAW and the VST (parity), no clicks or zipper noise, measured CPU, passes the validators, loads and saves in FL Studio, face fits at any display scale.
- Out of scope for now: signing and public release, macOS, AU/AAX. Planned, not built.

**Open for you to decide** (§10 lists them with my recommendations).

## 4. What already exists (start from these, don't rediscover them)

| Thing | Where | State |
|---|---|---|
| Psy Bass plugin repo | `../psy-bass` (`CONTEXT.md` first, `host-contract.md`, `plugin/README.md`, `REPORT.md`, `SOURCES.md`) | Works in FL Studio 2026 on Windows 11 with the studio face; Steinberg validator 46/47 (the one refusal is deliberate, > 384 kHz) |
| The proven pipeline, step by step, its gotchas and the new-plugin checklist | `docs/plugins/VST-DEV-workflow.md` (this repo) | Complete for "studio module → VST". **Read its gotchas table before building anything** |
| Research: stack verdict, alternatives rejected, quality gates, template improvements, release notes, sources | `docs/plugins/vst-forge-plan.md` | Complete (2026-10-16) |
| The face ↔ plugin message protocol | `docs/design/plugin-webview-protocol.md` | v1, used by Psy Bass |
| The plugin family design (one web editor everywhere) | `docs/design/plugin-spec.md` | Used by every studio face |
| Face kit, ParamBridge, AutoFace, VST face build | `packages/plugin-ui/` (`src/kit/`, `src/bridge*`, `src/vst/webview.ts`, `vst/`, `scripts/build-vst.mjs`) | In the studio; to be split out (§6) |
| Faust modules, shared Faust libs, build/facts/licence/measure/audition scripts | `packages/synth-dsp/` (`dsp/*.dsp`, `dsp/*.lib`, `scripts/`) | In the studio; to be split out |
| Module descriptors + wasm, Sounds, kits | `apps/web/public/wam/<id>/`, `apps/web/public/sounds/<id>/` | In the studio, generated |
| Descriptor/spec schema | `packages/synth/src/schema/spec.ts` | No imports; portable as is |
| Browser checks of a face | `~/pw/vst-face.mjs`, `~/pw/vst-face-size.mjs` | Work |
| Windows 11 VM with FL Studio | `../win11` (qemu/KVM, 6 GB, the VM reaches the PC at `10.0.2.2`) | Works |
| Wine FL setup | `~/wine-fl` | Builds and validates; WebView2 blank |
| Toolchain | llvm-mingw in `~/.local/opt/llvm-mingw-20261006-ucrt-ubuntu-22.04-x86_64`, Faust (`../faust-src`), Node 22 + tsx, CMake | Installed, no sudo needed |

## 5. The pipeline (how a plugin is made)

```text
idea ─▶ plugin brief ─▶ module package ───────────────────────────────▶ Creation Studio loads it by id+version
          (rounds)       modules/<id>/                                     (descriptor + wasm + face, one contract)
                          dsp/<id>.dsp ──faust -lang wasm──▶ wasm + descriptor (browser harness, the studio)
                          dsp/<id>.dsp ──faust -lang cpp───▶ C++ voice ─▶ voice/effect host ─▶ CLAP ─▶ clap-wrapper ─▶ VST3 (+ standalone)
                          face/ (React, kit) ──build-vst──▶ one self-contained HTML ─▶ choc WebView2 inside the plugin
                          sounds/*.json ─────────────────▶ factory presets (CLAP preset-load; .vstpreset later)
                          gates: parity, goldens, aliasing, clicks, CPU, param-ID registry, licence, clap-validator, pluginval, Steinberg
```

The 12 steps, the commands and their checks are in `VST-DEV-workflow.md` §1–§12; keep them, but the "snapshot from the studio" step (§1) disappears under D2: the package **is** the source.

## 6. The module package (the contract D2 needs; to design first)

Today one studio module is spread over five places (`synth-dsp/dsp/<id>.dsp`, `public/wam/<id>/`, `plugin-ui/src/instruments/<id>/`, `plugin-ui/src/layouts/`, `public/sounds/<id>/`). Psy Bass needed an extraction for that reason. The target:

```text
modules/<id>/
  module.json        id, version (semver), kind (instrument|effect), licence, parameters (frozen IDs, ranges, defaults, hidden), ports, voices,
                     latency/tail, CPU (phone-core units + the PC measurement), the descriptor version history and migrations
  dsp/<id>.dsp       the Faust source (imports only the shared libs, by name)
  face/              the hand-made face (React, the shared kit) or "auto"; its measured size
  layout.ts          the panel layout map (or hidden flags)
  sounds/*.json      factory Sounds
  host-contract.md   what the host must do (voices, MIDI, slides, retrigger, tempo, sidechain) with references
  test/              parity patterns, golden renders, gate config
  CHANGELOG.md       every version; a parameter rename is a new descriptor version with a migration
```

Rules: a host (the DAW, the VST template, the browser harness) reaches a module **only** through `module.json` + the built artefacts + ParamBridge, never inside its folder. A module never imports a host. The studio's boundary ratchet (`test/boundaries.test.ts`) gets a rule for this.

**Shared packages** (also consumed, not copied): `@forge/spec` (the descriptor schema, from `schema/spec.ts`), `@forge/kit` (face kit, ParamBridge core, AutoFace, the webview adapter, `build-vst`), `dsp/lib` (the shared Faust libs: fm, mfilter, dyn, xover, modfx, vowel, drive, driveos, truepeak, psyfx), `@forge/tools` (build, facts, licence gate, measure, audition, `wav.ts`, the analysis DSP).

**Where the packages live** is decision O1 (§10). My recommendation: **in vst-forge** (it is the from-scratch workshop and works alone), and Creation Studio consumes pinned versions as npm workspace/`file:` or git dependencies, with a sync check that fails when the studio pins an old version by accident.

## 7. Quality gates (every plugin, every build)

From `vst-forge-plan.md`, unchanged: clap-validator (+ a time-boxed fuzz), the Steinberg validator under Wine, pluginval strictness 5–10 (Windows), parity (C++ vs wasm, 96-frame chunks like a host) and golden renders at 44.1/48/96/192 kHz nulling below about −100 dBFS, an aliasing sweep, a zipper/click test under automation ramps, the frozen parameter-ID registry, the Faust licence gate + NOTICE, CPU via `measure` and faustbench. Plus the eight FL Studio checks of `VST-DEV-workflow.md` §12 in the VM. A test never pins a measured number (CPU, a golden's exact level); goldens update only on purpose.

## 8. The plan

**Phase 0 (one session): the module contract.** Write `module.json`'s schema and the package rules (§6) as a design doc; pick O1; list for Psy Bass where each of its five parts moves. Done when the user approves the contract.

**Phase 1: spikes** (one day each, each proves one thing; from `vst-forge-plan.md`):
1. WCLAP: the Psy Bass C++ host built to wasm32 plays in a browser host; decides whether the harness runs the real host.
2. `clap.webview`: our face through the draft extension in FL Studio, or keep choc's window.
3. WebView2 cost: 1, 8, 16 instances in FL (RAM, processes, open time), shared environment or not.
4. pluginval + clap-validator on Psy Bass: what they catch that Steinberg's validator misses.

**Phase 2: the forge repo** (three lanes after the spikes):
- **F1 tools + template:** the repo, `@forge/tools`, the generic CLAP template (instrument host and effect host: latency, tail, bypass, sidechain), versioned state with migrations, the WebView2 fixes (vendor user-data folder, `AllowHostInputProcessing`, create on open, DPI), gates as local scripts. Psy Bass as `modules/psybass`, parity-identical.
- **F2 kit + harness:** `@forge/kit` and `@forge/spec` extracted; `build-vst` for any module; the browser harness (play a module with keys/MIDI, its face live, spectrum and meters, A/B against the last build).
- **F3 docs + planning:** the workflow doc (this file + `VST-DEV-workflow.md` merged for the forge), `docs/brief-template.md`, a `/plugin-planner` skill (one plugin's brief as rounds, like `/cs-co-planner`), the VM recipe.

**Phase 3: the studio consumes the packages** (= the DAW's Wave 4): the studio loads modules by id+version through the contract, its five-place layout goes away, the boundary ratchet enforces it. Done when Psy Bass in the DAW and in FL come from the same package and a module upgrade touches no DAW file.

**Phase 4: proof from scratch:** a first new plugin made only with the forge, an **effect** (tests the second host mode), e.g. the studio's Drive or multiband.

**Later:** signing (jsign; Azure Artifact Signing or an OV certificate), an Inno Setup installer, macOS (a Mac runner, rcodesign), Arm64EC.

## 9. Working rules for the session that builds this

- Read this file, then `VST-DEV-workflow.md` (gotchas!), then `vst-forge-plan.md`, then `../psy-bass/CONTEXT.md`.
- Never print keys or tokens (`.env`, `~/.codex/auth.json`, `~/.ssh`, the HF token). No sudo: system packages go in a script the user runs. The user runs GitHub pushes.
- Never use `danger-full-access`, `--always-approve`/`--yolo`/`bypassPermissions` or `--dangerously-skip-permissions`.
- Workers (codex, grok, agy, Sonnet) work in their own local clones; guides in `creation-studio/docs/workers/`. No browsers in workers.
- Audible results go to `~/Downloads/`; the user listens. Faust wasm gotcha: write `sq(x)` instead of `x*x` (else a `powf` call per sample).
- Changes in Creation Studio follow its `CLAUDE.md` (coordinator-only files, the full suite under `flock`, browser checks only on the "Browser checks" song). While a DAW wave is in flight, don't change studio files the wave owns.
- PC: Ubuntu, Ryzen 7 5800XT, 15 GB RAM, RTX 3060. No local GPU models beside builds.

## 10. Open decisions (with my recommendation)

| # | Question | Recommendation |
|---|---|---|
| O1 | Where the shared packages live | **In vst-forge**; the studio consumes pinned versions (alternatives: inside the studio as `modules/`, with the forge consuming them; or a third `cs-modules` repo) |
| O2 | How the studio consumes them | npm workspace path or `file:` dependency on this PC first; git tags later |
| O3 | The vendor name (WebView2 folder, plugin IDs; `studio.synth.*` today) | Choose once, before the next shipped build: IDs are frozen after |
| O4 | The first new plugin | An effect (Drive or the multiband) |
| O5 | When signing starts | Only when a plugin leaves this PC |
| O6 | Order against the DAW | Phase 0 and the spikes can run now in another session (no studio files touched); Phase 2's extraction waits for DAW Wave 3 to merge; Phase 3 is Wave 4 |
