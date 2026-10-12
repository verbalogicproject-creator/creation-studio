# Task: DK3 lane P: factory presets for every module (at least 4 each), the user-preset routes, and presets for agents

You are an implementation worker on Creation Studio, a private web DAW for psytrance. Do the whole job without asking questions. **Never stop the lane for one gap:** build the rest, leave that piece out, and list it in the report.
Work only in `../cs-dk3-p`, a local clone on branch `codex/dk3-p`. Codex cannot commit: leave the work uncommitted and list the commits you would make (one per part, each ending with "Co-Authored-By: GPT-6.1 Sol via Codex <noreply@openai.com>"). Never push.
Lane A (the Mixer) works at the same time in `apps/web/src/desk/mixer/`; you don't touch the desk.

## Read only this

- `docs/reviews/how-it-works-2026-10-11.md` §7.11 (from "### 7.11" to "### 7.12"): the format, where presets live, the example names, the rules.
- `packages/synth/src/schema/preset.ts`: `ModulePreset` (`id`, `name`, `module {id, version}`, `params`, `data?`, `tags` from the fixed `PresetTag` list, `origin`, `description?`, `created`) and `PRESET_SCHEMA_VERSION`. Applying one is the command `{op:"apply_preset", address, preset}`. Parameters the preset leaves out return to their defaults.
- The parameters of each module: `apps/web/public/wam/<id>/descriptor.json` (`parameters[]`, with `name`, `min`, `max`, `default`, `label`). Use only names that exist, within their ranges.
- `apps/server/src/sounds.ts`: the Sound routes. Copy their shape for user module presets (safe ids, the data folder, no path from unchecked input).
- `apps/web/scripts/make-sounds.mjs`: how factory Sounds are written. Instruments' presets are Sounds.
- `packages/plugin-ui/src/gates.ts` `PRESETS_NOT_YET` and `packages/plugin-ui/test/gates.test.ts:87-95`: the gate counts `apps/web/public/presets/<module>/*.json` plus the Sounds per module. The list must be exact, so take off each module you complete.

## The task

**P1. The factory presets.** Write `apps/web/scripts/make-presets.mjs`, which writes `apps/web/public/presets/<module>/<id>.json` and `apps/web/public/presets/index.json`, like `make-sounds.mjs`. Then run it.
- **Every effect, utility and modulator gets at least 4 presets:** eq3, proeq, profilter, comp, limiter, delay, room, zita, space, vowel, blend, utility, crossover, mix, lfo, envfollow, random.
- **Names and starting points for psytrance work.** Use the §7.11 examples where the module fits. Make each set useful and distinct, not 4 variations of one value. For example:
  - LFO: wobble 1/8, slow drift, gate 1/16, random steps;
  - Utility: mono below width, phase flip, gain trim −6 dB, wide;
  - Crossover: kick and bass split points.
- **Instruments come through `make-sounds.mjs`:** top up Kick, Sample Synth and the Drum Kit to at least 4 Sounds each. The Drum Kit's Sounds are kits: use pads from the shipped Psy Starter kit (`apps/web/public/kits/`).
- **Rules:**
  - no artist or product names;
  - tags from `PresetTag` only;
  - every value within its parameter's range;
  - `origin: "factory"`, `created: "2026-10-11"`;
  - a one-line plain `description` that says what it is for.
- **Test** (`apps/web/src/pages/Synth/presets.test.ts`): every file parses with `ModulePreset`, every parameter exists in the module's descriptor and is within range, and the index matches the files.
- Shrink `PRESETS_NOT_YET` to the modules still under 4 (ideally none).

**P2. User presets on the server.**
- Routes `/api/module-presets`; `/api/presets` is taken by the Lyria cue packs. All are mounted in `apps/server/src/app.ts` with one line, behind the same guard:
  - `GET ?module=` lists factory and user presets, factory first;
  - `POST` saves a user preset; the server sets the id, origin and created date;
  - `PATCH /:module/:id` renames or retags one;
  - `DELETE /:module/:id` removes one.
- User presets live in `<data>/presets/<module>/<id>.json`.
- New file `apps/server/src/module-presets.ts`, with tests in `apps/server/test/module-presets.test.ts`. Use a throwaway `STUDIO_DATA`; `apps/server/test/journal.test.ts` lines 1–4 show the setup.

**P3. Presets and Sounds for agents.**
- New `packages/synth/src/node/presets.ts`, exported from `node/index.ts`: `factoryPresets(module?)`, `userPresets(module?)`, `listSounds(module?)`. They read the same folders as the server: the factory folders are found from the package (`apps/web/public/...`, overridable with `STUDIO_PRESETS_DIR` / `STUDIO_SOUNDS_DIR`), and the user folders sit under `dataDir`.
- Point `apps/server/src/sounds.ts` and `module-presets.ts` at these readers if that stays a small change; otherwise leave the Sounds route as it is and say so.
- MCP `list_module_presets {module}` and `list_sounds {module?}`, in a new `packages/mcp/src/preset-tools.ts` registered by one line in `packages/mcp/src/index.ts`. Both descriptions say they are free and name `apply_preset` / `apply_sound`.
- CLI `studio presets-of <module>` and `studio sounds [module]`, in a new `packages/cli/src/preset-tools.ts` registered by one line. `studio presets` already lists the cue packs, so don't change it.

**P4. Auditions** (the user listens before the merge): write `apps/web/scripts/audition-presets.ts`, run with `node --import tsx`.
- For each effect and utility preset, render a short loop (4 bars at 145 BPM, the psy template from `apps/web/src/pages/Synth/template.ts`, or `createSong`'s psy template) with the module inserted on a fitting channel (EQ and filters on the bass, reverbs and delays on a return, comp on the bass), the preset applied through `applyEnvelope`, and `renderSongToFile`.
- Render the module bypassed once, as a reference.
- Write to the folder given as the first argument, named `<module>-<preset>.wav`.
- Modulators: render the LFO and Random presets cabled to the bass cutoff.
- **Run it** into `../cs-dk3-p/auditions/` (don't commit the WAVs; add `auditions/` to the clone's `.gitignore` only if one exists for that path). The coordinator copies them to the user's Downloads.

## Files you own

- New: `apps/web/scripts/make-presets.mjs`, `apps/web/public/presets/**`, `apps/web/scripts/audition-presets.ts`, `apps/web/src/pages/Synth/presets.test.ts`, `apps/server/src/module-presets.ts`, `apps/server/test/module-presets.test.ts`, `packages/synth/src/node/presets.ts`, `packages/mcp/src/preset-tools.ts`, `packages/cli/src/preset-tools.ts`, and their tests.
- Edit:
  - `apps/web/scripts/make-sounds.mjs`, and the Sounds it writes;
  - `packages/plugin-ui/src/gates.ts` (shrink `PRESETS_NOT_YET` only);
  - one line each in `apps/server/src/app.ts`, `packages/synth/src/node/index.ts`, `packages/mcp/src/index.ts` and `packages/cli/src/index.ts`;
  - `apps/server/src/sounds.ts`, only for P3's reader switch;
  - `README.md`, its CLI and MCP lists.
- Nothing in `apps/web/src/desk/**`, `packages/synth/src/schema/**`, `commands.ts`, `routing.ts` or `validate.ts`.

## Rules and gates

- Follow `docs/workers/rules.txt`. Nothing here spends money.
- Gates:
  - typecheck while you work: `npm run typecheck`;
  - the focused tests: `npx vitest run apps/web/src/pages/Synth/presets.test.ts apps/web/src/pages/Synth/sounds.test.tsx apps/server/test/module-presets.test.ts packages/plugin-ui packages/mcp packages/cli`;
  - `npm run build` once at the end.
- Never the whole suite, never `flock`, no browser.

## Report

- P1–P4: Done, Blocked (the reason and one question) or Cancelled.
- The commits you would make.
- The files, and the preset count per module.
- The gate results with numbers.
- The audition folder's file list.
- Cite `path:line`.
