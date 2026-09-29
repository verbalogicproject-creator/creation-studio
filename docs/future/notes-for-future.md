# Notes for the future

Short notes on where things could go later. They are not plans and not commitments. Graded ideas that emerged while building are in `future-upgrades-emergent-insights.md`; scheduled work is in `docs/synth/PLAN.md`.

| Date | Note | From | Depends on |
|---|---|---|---|
| 2026-09-29 | **The one-shot forge as a standalone VST3 plugin.** The 1/16 note sampler (a Lyria sound or an uploaded audio file, sliced, mangled, shaped with an AHDSR, played from the keys) could be its own plugin for FL Studio and other hosts, apart from Creation Studio. | The user | The forge itself (insight E12, decided at the P2 gate); the plugin route in phase P5 (Faust to CLAP and VST3). Open question: a plugin can't hold the Lyria key or spend money safely on its own, so generation would go through the studio (or a companion app) and the plugin would load the finished samples; uploads and mangling can live inside the plugin. |
