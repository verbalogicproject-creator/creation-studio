# Notes for the future

Short notes on where things could go later. They are not plans and not commitments. Graded ideas that emerged while building are in `future-upgrades-emergent-insights.md`; scheduled work is in `docs/synth/PLAN.md`.

| Date | Note | From | Depends on |
|---|---|---|---|
| 2026-09-29 | **The one-shot forge as a standalone VST3 plugin.** The 1/16 note sampler (a Lyria sound or an uploaded audio file, sliced, mangled, shaped with an AHDSR, played from the keys) could be its own plugin for FL Studio and other hosts, apart from Creation Studio. | The user | The forge itself (insight E12, decided at the P2 gate); the plugin route in phase P5 (Faust to CLAP and VST3). Open question: a plugin can't hold the Lyria key or spend money safely on its own, so generation would go through the studio (or a companion app) and the plugin would load the finished samples; uploads and mangling can live inside the plugin. |
| 2026-09-30 | **A pad-code easter egg.** A tap sequence on the Drum Kit pads (for example 1, 2, 6, 6, 7, 8, 8) opens the Dev panel, with a short unlock roll through the pads and a "Dev unlocked" tape. Rules when it is built: the visible Dev key stays (the code is a second door, never the only one); taps count only within about 3 s and only while the transport is stopped, so it never fires during a jam; the sequence is one constant with a pure, tested matcher. | The user | The Drum Kit panel (B5-kit). Small: about 30 lines. Fun, not a feature. |

