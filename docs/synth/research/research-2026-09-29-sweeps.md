# Research sweeps, 2026-09-29: FL Studio integration, AI in DAWs, open-source code

Three read-only research agents (Sonnet) searched GitHub, arXiv, vendor docs and producer surveys. This is the digest of what they found; claims they could not confirm are marked unverified. It feeds the unified plan in [`../PLAN.md`](../PLAN.md).

## 1. FL Studio integration
- **FL MCP servers already exist:** `karl-andres/fl-studio-mcp` (MIT, SysEx over loopMIDI) and `rosasynthesiz/flstudio-mcp` (67 tools, licence unverified). `MaddyGuthridge/Flapi` (MIT, unmaintained). API stubs: il-group.github.io/FL-Studio-API-Stubs.
- **Device scripts** can drive transport, mixer, channels, plugin parameters, patterns/playlist selection. They **cannot read or write notes**, do network or subprocesses, or (reliably) file I/O. SysEx over a virtual MIDI port is the data channel.
- **Notes** go through a separate piano-roll script (`flpianoroll`), which must be triggered by a menu/keystroke (fragile: steals focus).
- **Plugin route:** `faust2clap` is in the Faust distribution (paper arXiv 2606.13193); VST3 via `faust2juce`. FL loads VST3 and CLAP. JUCE licence: free under $20k revenue, paid above (GPL fallback documented for JUCE 8; check JUCE 9). iPlug2 (permissive) and DPF (ISC) are alternatives. JUCE 8 WebView can host a React UI (UI only, never audio).
- **ReWire is dead.** Exchange = drag WAV/MIDI (our PPQ 960 works), virtual MIDI, MIDI clock; Link support in FL unverified.
- **Embedding:** plugin = Faust DSP + thin shell first; the TS engine stays outside. A C++ port is the long-term, costly option.
- To test on the PC: whether a `.pyscript` can read a file; SysEx throughput; FL's Python/API version.

## 2. AI in DAWs (what producers accept)
- Surveys (Sonarworks/SOS 2026; MusicTech/MBW): producers accept **labour-saving** AI (stem separation 73.9% of AI users, mastering/EQ 45.5%) and reject full-song generation (82% against). They want control, editable output (MIDI, presets, parameter diffs), region-scoped generation, loudness-matched audition, clear training/licence provenance.
- **Local models for the RTX 3060:** `beat_this` (beats + downbeats, MIT, tiny; maybe phone via ONNX), SwiftF0 (pitch, MIT, tiny, phone-capable), Basic Pitch (already in use), BS-RoFormer / htdemucs (stems; **htdemucs weights are research-only**, prefer MIT checkpoints; PC only), BTC (chords, MIT code), Stable Audio Open/3 Small (local SFX/texture, Community Licence, < $1M revenue), ACE-Step 1.5 (local generation with repaint; MIT to verify), DDSP (Apache). **Avoid:** MusicGen weights (CC-BY-NC), MT3, YuE, Chordino (GPL) linked in.
- **Ideas missing from R1–R12** (ranked by the research):
  1. **Grid-conform Lyria takes** with beat/downbeat tracking (the enabling step).
  2. **Stem separation** feeding the existing tools.
  3. **FL hand-off pack**: stems + per-stem MIDI + tempo map + key + loudness report in one zip.
  4. **Pattern Players**: rule-based, editable MIDI generators (bass, arp, chords) that follow a chord lane and section markers.
  5. **Harmony lane**: chord/key track that Lyria prompts, bass and arps all read.
  6. **Sound match**: fit one of our synth patches to a reference sound (Lyria pad, sample) by search over its parameters.
  7. **Provenance gate on export** (warn when non-commercial or research weights are in the chain).

## 3. Open-source code to reuse or study
- **Reusable (permissive):** faustlibraries `ve.diodeLadder`, `ve.moogLadder`, `ve.korg35LPF` (STK-4.3), `sy.kick` skeleton, `re.jpverb`/`re.greyhole` (MIT), `ef.cubicnl`, `ef.softclipQuadratic`; Sanfilippo `limiterStereo` (MIT) as the limiter; `padenot/ringbuf.js` (MPL-2.0) as a reference; `g200kg/webaudio-controls` and `webaudio-pianoroll` (Apache-2.0) as references; `djipco/webmidi` (Apache-2.0).
- **GPL-only inside faustlibraries (keep out of the sellable profile):** `co.limiter_lad_*`, `co.FFcompressor_N_chan`/`FBcompressor`/`RMS_*`, `re.vital_rev`. Licence of `re.zita_rev1_stereo` and `re.dattorro_rev` still to confirm (we use Zita today).
- **Study only (GPL/AGPL; port ideas, not code):** Surge XT `sst-filters`/`sst-waveshapers` (ADAA anti-aliasing for cheap clean distortion) and its modulation routing; Vital's drag-to-modulate UX; openDAW's piano roll/timeline TypeScript; Zrythm's automation model; BespokeSynth's small modulators.
- **TB-style slide:** no open Faust implementation; write it (one-pole lag on pitch, legato-triggered, ~10 lines).
- **Psytrance starting values:** kick decay 60–90 ms, click 2–5 kHz, fundamental 50–70 Hz; bass decay 120–160 ms, low-pass 200–260 Hz, high-pass ~40 Hz; duck 2–4 dB recovered before the next 16th (matches LABS §21).

## 4. SAG-synth tooling (full report: [`research-sag-synth-tooling.md`](research-sag-synth-tooling.md))
Adopt: `Envelope.source` (ui/agent/midi), frozen-list contract test, pure audio assertion helpers, Dev panel (ring fill, underruns, worker stall, CPU per module, command log, revisions), stable `data-ctl` ids + UI sweeps. Rebuild the agent bridge securely on Hono: `/api/dev/bridge`, loopback/STUDIO_TOKEN, off by default, verb whitelist, **no spend verbs**, edits via base revision.
