# Brief: extract the Psy Bass into its own repo, for a VST later

You are building a new, self-contained repository at `~/Desktop/codex/my_project/psy-bass/` from the Psy Bass instrument of the Creation Studio repo (`~/Desktop/codex/my_project/creation-studio/`). Infer scope and act without asking; stop and report only on a real blocker.

**The goal:** a cold-started AI that has only `psy-bass/` (never Creation Studio) can plan and implement the Psy Bass as a VST3/CLAP instrument for FL Studio on Windows 11, and prove the plugin sounds the same as the studio's Psy Bass. You are not building the VST now: you are building everything it needs.

## Non-negotiables

- **Creation Studio is read-only.** Never edit, move, commit or run its servers. Read it, copy from it.
- Write only inside `~/Desktop/codex/my_project/psy-bass/`.
- Never read or copy `.env`, `~/.codex/auth.json`, `~/.ssh`, `~/creation-studio-data/` (the user's songs and library) or any key. Never print a secret.
- No spending, no cloud model calls. Network only to fetch build tools (for example a Faust release) if you need them; say what you fetched.
- No `sudo`. Install tools in user space (`~/.local/`) if needed.
- Git: `git init` a local repo with the user as author (`Eyal Nof <342732155+Architect-of-knowledge@users.noreply.github.com>`). Commit after each finished step. **Do not create a remote or push**; the user makes the private GitHub repo.
- Licence: **Apache-2.0** for our code (`LICENSE`, `NOTICE`, an SPDX header in each source file). Third-party code keeps its own licence (below).
- Every copied file is listed in `SOURCES.md` with its origin path and the Creation Studio commit (`git -C ../creation-studio rev-parse HEAD`).

## Read first (in Creation Studio)

- `CLAUDE.md` (Rules: Faust first, frozen parameter names, licences, "tests never pin measured numbers").
- `packages/synth-dsp/dsp/psybass.dsp`: **the source of truth for the sound**, 299 lines of Faust, imports only `stdfaust.lib`. `declare options "[midi:on][nvoices:16]"`; `bpm` and `retrig` are hidden parameters the host writes.
- `apps/web/public/wam/psybass/descriptor.json` and `dsp-meta.json`: the 39 parameters (names, ranges, units, defaults). These names become the plugin's automation IDs and are **frozen**.
- The host side, which is not in the `.dsp` and which a plugin must reproduce: search `packages/synth/src/engine/compile.ts`, `engine/events.ts` (and `packages/synth/src/fit.ts`) for `psybass`, the voice allocation, glide and slide (the `retrig` counter), accent, the tempo written to `bpm`, and note on/off.
- `packages/synth-dsp/scripts/facts.ts` and the DSP build (how the `.dsp` becomes WASM through `@grame/faustwasm` 0.18.5).
- Tests and goldens: `packages/synth-dsp/test/psybass.test.ts`, `drive.test.ts`, `packages/synth-dsp/test/goldens/` (Psy Bass entries).
- The face: `packages/plugin-ui/src/instruments/psybass/` (`PsyBassFace.tsx`, `model.ts`, CSS), the kit it imports (`packages/plugin-ui/src/kit/`), the `ParamBridge` contract (`packages/plugin-ui/src/bridge.ts`), and `docs/design/plugin-spec.md` (one web editor everywhere: the studio now, a CLAP/VST3 webview later).
- Presets: `apps/web/public/sounds/psybass/*.json` (factory Sounds).
- Findings in `LABS.md`: §21 (the kick masks the bass; TPT filter), §26 (Psy Bass v2), §28 (the envelope locked to the tempo), §29, §35 (the user's ears), §52 (parity), §102 (drive), and any other section mentioning the Psy Bass; `docs/workers/reports/psybass-voice2.md`; the kick and bass fit (`docs/workers/briefs/inv036-kickbass-fit.md`).
- The VST direction already planned: `docs/reviews/implementation-plan-2026-10-11.md` (direction E, the PF track: CLAP spike first, then VST3; clap-wrapper, choc WebView, the VST3 SDK) and `docs/synth/PLAN.md`.

## Build, in this order (commit after each)

1. **`source/`: the snapshot.** Copy the `.dsp`, descriptor and meta, presets, the face (with the kit files it needs and `bridge.ts`), the relevant tests and goldens, and the plugin spec. Keep the original folder names under `source/` so origins stay obvious. Copy, don't link.
2. **`host-contract.md`: what the host does around the DSP.** From the engine code, write exactly what a plugin host must do: MIDI note on/off to voices (16 voices), mono/legato and glide behaviour, when `retrig` is bumped (slides), what `bpm` receives and when (the tempo-locked envelope: one step = 15000/bpm ms; `sync`, `sync_decay`, `sync_release`), accent, velocity, the `gain`/`level` path, sample rate assumptions, and what the hidden parameters mean. Cite the engine file and line for each rule. This is where ports usually go wrong: be precise.
3. **`standalone/`: a native version, the core of the future VST.**
   - Generate C++ from `psybass.dsp` with Faust (`-lang cpp`, a `mydsp` class). Check first whether `@grame/faustwasm` can emit C++. If not, install a Faust release in user space. Record the Faust version and command in `standalone/README.md`.
   - Write a small C++ command-line renderer (CMake, no dependencies beyond the standard library): it plays a note pattern (a simple text or JSON list of notes with start, length, pitch, velocity, slide, accent) at a given tempo through the generated class, implementing `host-contract.md`, and writes a 48 kHz float WAV.
   - **Parity check:** render the same patterns with the studio's own WASM build (a Node script that loads the `.wasm` from `source/`, or the studio's existing render path, run read-only) and compare. Pass when the null test (C++ minus WASM) is below a stated threshold you justify (for example −60 dBFS peak) for at least three patterns: a rolling offbeat line at 145 BPM, a slide line, and a sync-envelope line at two tempos. Put the patterns, both renders and the numbers in `standalone/parity/`. Never pin measured numbers in tests; check thresholds.
   - This native path (Faust → C++ class + host contract + parity) is what a VST wraps later, whichever framework is chosen.
4. **`CONTEXT.md`: the single entry point for a cold AI.** It must stand alone. Sections:
   - What the Psy Bass is: a psytrance rolling bass, its sound intent, the user's taste in their words where the docs record it.
   - Signal flow (oscillators, super-saw, sub, voice 2, TPT filter and its envelope, the AHDSR, sync mode, drive, level), with a diagram.
   - A parameter table: name (frozen ID), range, unit, taper, default, what it does, hidden or shown on the face.
   - Note, slide, accent and envelope behaviour (summarise `host-contract.md` and link it).
   - The face and the one-web-editor plan (`ParamBridge`, the webview), with screenshots if you can render them without a browser, or a description.
   - Measured CPU (phone-core units, LABS) and what it implies for a plugin.
   - Distilled LABS findings with their section numbers.
   - Decisions to respect: Faust first; parameter names frozen once a plugin ships; the plugin family's "glass and bezel" design; FL Studio on Windows 11 is the target host; Apache-2.0.
   - The VST options already considered (CLAP first then VST3; clap-wrapper, choc WebView, VST3 SDK; Faust's own architecture targets), with each licence **verified** from its source, or marked unverified.
   - **Licences:** ours Apache-2.0; for every Faust library function the `.dsp` uses (`stdfaust.lib` pulls several libraries), the licence of that library, and whether generated code carries an obligation.
   - Open questions for the VST planning session, and how to verify a port (the parity recipe).
5. **`README.md`** (short: what this is, layout, how to build and run the standalone and the parity check) and **`SOURCES.md`**.
6. **The cold-start self-test.** Re-read only `psy-bass/` as if you had never seen Creation Studio, and list every question a VST implementer would still have. Fill each gap you can from the sources; list the rest in `CONTEXT.md` under "Known gaps".

## Report (print at the end, and save as `REPORT.md`)

What was copied (counts), the Faust version and how C++ was generated, the parity results per pattern with the threshold, the known gaps, anything you fetched or installed, the commits, and anything you could not do and why. Report only what you actually ran; never claim a check you did not run.
