# Task: WT2, wavetables to play: more built-in tables, the free AKWF set, importing your own, and resampling. Sonnet, clone `../cs-wt2`

You are a Sonnet implementation worker on Creation Studio, a private psytrance DAW.
- **Where:** work only in `../cs-wt2` (branch `claude/wt2`).
- **Commits:** commit after each part, ending with "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>". Never push.
- **Gaps:** never stop the lane for one gap; build the rest and report it.

## What exists (WT1, merged)

- `packages/synth/src/engine/wt.ts`: `WT_SIZE = 2048`, `WT_MAX_FRAMES = 256`, `buildMips(frames, sampleRate)`, `tableFromHarmonics`, `morphTable`, `analogTable`, `formantTable`, `WT_FACTORY_IDS` (16) and `factoryFrames(id)`.
- `packages/synth/src/engine/wavetable.ts`: `WtTableRef = { kind: "factory" | "asset"; id }` in node data `osc1Table` / `osc2Table` (`wavetableData`); `loadWavetable` **refuses `asset` refs** today ("WT2 must decode…"). `packages/synth/src/engine/compile.ts:71` already collects asset table ids into the song's sample ids, so the engine's sample loading already fetches them.
- **The sample pipeline you reuse:** built-in sounds are `kit:<kit>/<sound>` ids, resolved in Node by `builtinKitSample` (`packages/synth/src/node/faust.ts`) and in the browser by `KIT_ASSET` / `sampleUrl` / `resolveSampleWav` (`apps/web/src/pages/Synth/samples.ts`); library assets go through `/api/samples/:id/wav`. Decoded samples reach the engine as `Program.samples` (`packages/synth/src/engine/core.ts`, see how the Drum Kit and Sample Synth read them).
- Research and licences: `docs/synth/research/wavetables-fx-dsp-2026-10-12.md` (AKWF-FREE is CC0 and may ship; the others are import-only; never Surge or Galbanum; the Serum `clm ` chunk format).

## The task

**1. Asset tables play.** An `asset` ref names a mono WAV of N × 2048 samples (N from 1 to 256). `loadWavetable` builds the frames from the decoded sample (channel 0) instead of refusing, cached by id and rate like factory tables. A missing or malformed table plays silence and says so through the existing missing-media path (never substitutes another table). Tests with a fixture table.

**2. Shipped tables: `wt:<pack>/<name>`.** A new built-in id form beside `kit:`, resolved from `apps/web/public/wavetables/<pack>/<name>.wav` in Node (`faust.ts`) and the browser (`samples.ts`), treated as built-in media wherever `kit:` is (`packages/synth/src/project.ts`, `packages/synth/src/node/projectio.ts`, `apps/web/src/pages/Synth/picker.ts`: grep for `kit:` and cover each). A `wt:` table is an `asset`-kind ref.

**3. More generated tables:** about 24 more in `wt.ts` (to about 40): analog morphs (saw to square, triangle to saw), harmonic sweeps (odd, even, bell partials), vowel and formant morphs, FM-made (ratios 1:1 to 1:7 with rising index), digital (bit and step), metallic, and psy growl seeds. Each has a plain one-line description in an exported list so the face can show it.

**4. AKWF (CC0), converted and shipped.** Download the AKWF-FREE repository once (https://github.com/KristofferKarlAxelEkstrand/AKWF-FREE) into a scratch folder outside the repo (never commit the raw files). Pick families that suit psytrance (for example the FM, overtone, granular, distorted, and basic families), resample each 600-sample cycle to 2048 with a band-limited method, and stack each family (or a slice of it) into tables of 16 to 64 frames by brightness: about 40 to 60 tables as `apps/web/public/wavetables/akwf/<name>.wav`. Write `apps/web/public/wavetables/index.json` (id, name, frames, pack, licence `CC0-1.0`, source URL, one-line description) and `apps/web/public/wavetables/akwf/LICENSE.txt` quoting the pack's CC0 statement. Keep the total under about 15 MB.

**5. Import your own:** `POST /api/wavetables/import` (raw WAV bytes, like `/api/samples/upload`, behind the same guards): reads Serum's `clm ` chunk for the frame size (else 2048), resamples frames to 2048 if needed, caps at 256 frames, writes a normalised mono WAV into the library as an asset with `kind: "wavetable"` in its metadata and the pack's licence as "user import" (never re-shared), and returns the asset. **Resample:** `POST /api/wavetables/from-asset {id, frames}` turns any library audio (a take, a render) into a table: ffmpeg to mono 48 kHz, split into equal slices, align each slice's start to a rising zero crossing, resample each to 2048. Both free (no spend). Routes in a new `apps/server/src/wavetables.ts`, mounted like `samples.ts`.

**6. The page:** a **Wavetables** section in the desk's Samples and kits window (`apps/web/src/desk/windows/tools.tsx` and its part): the built-in tables (generated and AKWF, with a small drawn frame and the description), your imported ones, an Import button (file chooser, like the Drum Kit's Sample button in `apps/web/src/desk/plugin/drumkitMedia.ts`) and "Make a table from…" a library asset. Choosing a table for a Wavetable track's oscillator 1 or 2 is one undo step: one command that updates that node's `data.osc1Table` / `osc2Table` (find how other node data is edited, for example the Drum Kit's pad commands in `apps/web/src/pages/Synth/drumkit.ts`). Also expose it as a bridge action `table` (`{ osc: 1 | 2, ref }`) in `apps/web/src/pages/Synth/pluginbridge.ts` so the coming Wavetable face can use it. No native `<select>` (use `apps/web/src/desk/editors/Choice.tsx`), no middle dots, no hard-coded colours (`apps/web/src/desk/wording.test.ts`).

**7. Tests and a listen:** asset tables decode and play (chunk-independent render), `wt:` ids resolve in Node and the browser helper, the import route parses a `clm ` fixture and a plain WAV, resample aligns zero crossings, the command is one undo step. Render a short sweep of 3 AKWF tables and 2 new generated ones (position 0 to 1 over 4 bars at 145 BPM, soloed) into `../cs-wt2/auditions/` (not committed) and report each file's level.

## Files you own

`packages/synth/src/engine/{wt,wavetable}.ts` (tables and loading), the `wt:` resolution lines in the files of part 2, `apps/web/public/wavetables/**`, `apps/server/src/wavetables.ts` and its mount line in `app.ts`, the Samples window's Wavetables section, the `table` bridge action, a conversion script `packages/synth-dsp/scripts/make-akwf.ts`, and the tests. Never `packages/synth/src/schema/**`, `commands.ts` or `validate.ts` (if you need a schema change, say so and work around it).

## Gates

`npm run typecheck`, `npx tsc -p apps/web --noEmit`, focused tests (`npx vitest run packages/synth/test/wavetable.test.ts packages/synth/test/wt.test.ts apps/server/test apps/web/src/desk packages/plugin-ui` plus your new files), `npm run bundle -w packages/synth` if engine files changed, and `npm run build` at the end. Never the whole suite, never `flock`, no browser, no process left running.

## Report

Parts 1–7: Done, Blocked or Cancelled. The commits. The table list (count by pack, total size). The audition levels. Cite `path:line`.
