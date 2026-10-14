# Coordinator follow-up (2026-10-14): the gain hook is approved. Finish lane E

**Approved:** add an optional per-voice gain-envelope hook to `AudioPlayer.render()` (and whatever the voice needs to carry it), beyond the earlier `stop()`-only limit. Keep it narrow: existing audio channels must render bit-identically when no hook is given (test this against a fixture rendered before your edit, as W5 did).

Then finish the open parts: row levels (`row1_level`…`row8_level`, `gain`) and the equal-power launch crossfade of `xfade` ms, with tests (a crossfade's sum stays at constant power; a row level of -inf dB silences only that row).

The two `ffprobe` tests your sandbox denies are known: skip them by name as before and say so. Update `docs/workers/reports/oracle-engine.md` (Done for every part, the commits, gate numbers, the message contract). Leave the work uncommitted.
