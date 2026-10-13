# Suno API partner programme: application draft

*Drafted 2026-10-13 for the user to submit through Suno's intake form, which is linked from their product lead's LinkedIn post of July 2026. The user submits it; nothing here is sent automatically. Fill in the bracketed fields. Add to "Updates" when Oracle works, and attach a short demo then.*

## Short version (for a form field of about 500 characters)

Creation Studio is a private music studio and DAW with an AI that can see its own controls. It has a modular patch bay where any control can drive any parameter, and grounded assistants that point at the right knob instead of guessing. We are building **Oracle**, a generative instrument that plays like an instrument: a grid of loops in the song's key and tempo that refills itself while you play, steered by knobs you can patch to LFOs or a phone's tilt. Suno would be its highest-quality source.

## Long version

**Who:** [your name], independent developer and producer (psytrance and electronic music). [Country.] [Contact email.]

**What exists today** (working, in daily use):
- **A browser DAW** with a shared-memory audio engine, a playlist, mixer, piano roll, step sequencers and freeze. It has hand-designed instruments (wavetable, FM, psytrance bass, drum kit) and effects (EQ, compressor, multiband, binaural 3D delay).
- **A modular patch bay:** every parameter is a port, and a cable connects any source (control, macro, LFO, meter, painted shape, song position) to any parameter through one shared converter. It's the design of a modular synth, applied to a DAW.
- **"Glassbox" grounding** for AI assistants. Every control has a stable identity on a declared, drift-checked surface, so an assistant (local or cloud) acts on the exact control it means. Its answers carry citations to the code and findings.
- **Generation built into composing:** Lyria takes become audio blocks, one-shots and playable instruments. Local open models handle stems (Demucs), on-grid sketches (ACE-Step) and spoken vocal samples. Every paid call is priced and confirmed before it runs; nothing spends silently.

**What we would build with Suno: Oracle.** It's a generative clip launcher and phrase player.
- A grid of rows (drums, bass, lead, atmosphere, vocals, effects) and variations. You press a cell and it starts on the next bar, in the song's key and tempo.
- While you play, the grid fills with variations of what is playing, and every cell can be split into stems on the spot.
- Prompt knobs (energy, darkness, density) are patch-bay ports. Their position when the next generation starts shapes its prompt, so a performance literally steers what gets generated next.
- Performances are recorded as editable audio blocks in the song, not as a flat bounce.
- **Why Suno:** it has the strongest musical character and vocals of any engine. Oracle would use it as the premium source next to local engines, with per-call pricing shown to the musician and full provenance (engine, terms, date) recorded on every asset.

**Why this is new:** generated music used to be a finished file. Here it becomes an instrument you play live, and a set of parts that come apart into stems and are steered by the same modulation system as the synths.

**Responsible use:** official API only, no scraping or cookies. Spending is user-confirmed per call, with a daily budget. Provenance and terms are recorded per asset. No impersonation of artists: prompts never use artist names.

**Scale:** personal and small-studio use at first. [Mention any audience, releases or community if relevant.]

## Updates (fill in after Oracle works)
- [date]: Oracle C2 working: grid, quantised launch, recording. [link to a short demo video]
- [date]: …
