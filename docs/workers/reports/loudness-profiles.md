# Loudness profiles (G12), Sonnet worker, branch sonnet/loudness

## Parts
- Profiles in `packages/synth/src/node/export.ts`: Done. `LOUDNESS_PROFILES` (streaming -14/-1 default, club -8/-0.5 described as a starting point to confirm by ear), `CUSTOM_LOUDNESS_BOUNDS` (-24..-4 LUFS, -3..0 dBTP), `resolveLoudnessTarget`, `releaseSummary(m, target?)`, `ExportOptions.target`. `STREAMING_TARGETS` stays exported. The summary gains `profile`; nothing renamed. A bad custom target throws before rendering.
- Export sheet: Done. Picker, custom fields, note text, last choice in localStorage (try/catch) in `exportApi.ts` and `parts/ExportSheet.tsx`. The browser keeps its own copy of the profile table (it cannot import the node side).
- CLI and MCP: Done. `studio song export --target streaming|club|<lufs>,<truePeakDb>`; MCP `export_song` `target` (profile id or `{lufs, truePeakDb}` within bounds).
- Wording: Done. Notes read "club target -8 LUFS, 1.2 LU louder"; never "too loud".
- Tests: Done, with injected measurements only (no real render numbers).

## Outside the owned-files list (needed to reach the target)
- `apps/server/src/synth.ts` `ExportBody`: one `target` field with the same bounds, else the sheet's choice never reaches the export.
- `packages/cli/src/index.ts`: the `--target` option wiring.

## Gates
typecheck clean; build clean; 74 tests across export, export-report, synth-tools, exportsheet, export-flow, wording and boundaries pass; SAG and surface graph regenerated: no diff (nothing they read changed); their tests pass (22).

## Not verified
Browser look of the picker (needs the coordinator's Chrome check). Club values are unconfirmed by ear.
