# Wave 2 lane B: audio onto the playlist

*2026-10-15 — uncommitted worker result on `codex/wave2-audio-insert`.*

## Done

1. **Sample and pack-file playlist drops — Done.** `droppedSample()` keeps the existing pack-use, WAV conversion and attribution path, then asks the new server endpoint to run the local tempo DSP. A confident measurement produces `place_audio` with `stretch.mode: "stretch"`, the source BPM, source-tempo beat length, loop enabled, and `drop-<uuid>` ids. An ambiguous one-shot has no stretch, no loop, and gets its beat length from seconds at the song tempo. The async handler checks the open song before issuing its one command envelope. Built-in kit samples now use the same measurement route rather than being mistaken for library assets.

2. **Bake to tempo — Done, pending coordinator verb-table wiring.** `apps/server/src/conform.ts` accepts Origin-guarded POST only, measures the source with the DSP, sends it through `conformOracle`, stores a WAV-derived asset with parent/provenance metadata, and explicitly rejects GET. The client export `bakeTempo: EditorVerb` refuses clips without a measured tempo, calls the route, checks for a changed song, and updates the pattern asset plus clears `stretch` in one edit. It was deliberately not wired into `desk/editors/verbs.ts`, which is coordinator-owned in this wave.

3. **Samples window → Sample Synth — Done.** Samples may target Drum Kit or Sample Synth; only Drum Kit displays the pad selector. A pad-less `SamplePicker` hides Kit/Packs controls that mutate pads and uses `sampleDropPlan` to update the Sample Synth in one envelope. Magic remains Drum Kit-only.

## Tests and gates

- Focused drops, Sample Synth target, conform-route, wording and boundary suite: **5 files, 19 tests passed**.
- `npm run typecheck`: **passed**.
- `npm run build`: **passed**.
- `UPDATE_SAG_SURFACE=1 npx vitest run apps/web/src/desk/sag/surface.test.ts`: **1 file, 7 tests passed**.
- `UPDATE_SURFACE_GRAPH=1 npx vitest run packages/synth/test/surface-graph.test.ts`: **1 file, 12 tests passed**.

No browser or listening check was run. A manual check needs a server restart/build deployment because this adds server code: drop a measured pack loop onto an empty lane, then a busy span and again to confirm its track is reused; run **Bake to tempo** after the coordinator wires the exported verb; open Samples with a Sample Synth selected and load a library WAV. Listen for a seamless wrap after baking.

## Insight

Oracle conform needs audio immediately after a loop boundary for its seam crossfade. A Browser loop normally ends exactly at that boundary. Appending a tiny circular tail before giving it to `conformOracle` joins the playlist’s exact beat length with Oracle’s seam rule: the returned asset remains the requested length, but its wrap has real continuation rather than a duplicated/silent edge.

## Commits I would make

1. `feat(synth): place measured browser audio on playlist Co-Authored-By: GPT-5.6 Terra via Codex <noreply@openai.com>`
2. `feat(synth): bake stretched clips to tempo Co-Authored-By: GPT-5.6 Terra via Codex <noreply@openai.com>`
3. `feat(desk): target Sample Synth from Samples window Co-Authored-By: GPT-5.6 Terra via Codex <noreply@openai.com>`
