# Kick and bass: why the audition files sound better than the app's song (B16, 2026-10-02)

The user's report: the kick and bass in the download folder often sound better than in the DAW. This audit renders both through the same engine, measures them, and null-tests the pairs that should be identical. Script: `apps/web/scripts/parity-kickbass.ts` (`flock /root/projects/.heavy.lock npx tsx apps/web/scripts/parity-kickbass.ts`; WAVs and `results.json` go to the git-ignored `apps/web/scripts/out/parity/`). Read-only on engine code, no new DSP, nothing spent.

## Short answer

**The wiring is correct. The offline path from the song to the speakers is not what makes the audition sound better.** With the effects off, the parameters and note velocities equal to the audition's, the app's template song renders **bit-identical** to the audition (null test: no difference at all, kick and bass alone and together). The differences that remain are three, all in the song's data and not in the plumbing:

1. **The Drum Kit groove drives the master limiter**, which pushes the kick and bass down by about 2 dB and pumps them (only when the drums play; the audition has none).
2. **The template's bass parameters are a flatter, duller set than the audition's "rolling" or "punchy"** (less filter punch).
3. **The app plays the notes at their pattern velocity (127) where the audition plays everything at 105**, which makes the app louder and changes the note's shape.

Everything else (EQs, compressor, duck, sends, kick pitch, the signal routing) is neutral or inert, and is shown below by null test. A rewiring cycle is not needed; a change of the template's defaults is.

## What made the earlier `Download/creation-studio-parity/` files

No script or note in the repository produced them (searched LABS, `docs/`, all scripts, git log on every branch). `1-app-as-is.wav` has the same size as the renders here (4 bars, stereo, 16 bit), so it is a 4-bar render of the template. `2-app-no-compressor.wav` is 16 KB, a stub (about 0.1 s): that render failed or was cut, and it could not have shown anything. It would also have been identical to the first: the compressor is already bypassed in the template, and switched on at its defaults it does nothing (below). This audit replaces that pair.

## How it was measured

- Every render: 4 bars at 145 BPM, 48 kHz, stereo float, 0.5 s tail, the real `EngineCore`. The audition renders reproduce `audition-a4.ts` line for line (kick and bass into two strips, bass at -3 dB, kick default parameters, every note at MIDI velocity 105). The song renders use `renderSongToFile` on `psyTemplate()` with the Drum Kit channel muted unless noted.
- Loudness and true peak: ffmpeg `ebur128`. Band levels: ffmpeg high-pass and low-pass (2 poles each, so the edges are soft) then `astats` RMS; shown relative to the same render's total (level-matched), and absolute where it matters. Crest factor: sample peak minus RMS. The note envelope: 1 ms peak blocks over one 1/16 bass note (the second 16th of each beat, beats 4 to 15, mean) in a render with the kick muted.
- Null test: sample-by-sample difference of two renders, in dB below the first. "Bit-identical" means every sample is the same.
- The ears set (`ears/`) is level-matched to the audition's integrated loudness (-13.5 LUFS) with the peak held under -1 dBFS, so loudness cannot decide the comparison.

## The wiring check (null tests)

| Pair | Difference | Reading |
|---|---|---|
| Template, no effects, audition bass values, flat velocity 105, kick pitch 36, **vs the audition** (rolling, and punchy; kick and bass together, and bass alone) | **bit-identical** | The song path (compile, strips, buses, master) adds nothing and removes nothing. The wiring is correct. |
| The same with the kick pitch left at the template's 48 | bit-identical | The kick's note number does not matter (the kick plays its own tune). |
| The factory Sounds "Rolling (link)" and "Punchy (link)" as the template's bass, same conditions, vs the audition | below -180 dB (rounding) | The factory Sounds are the audition sets; they omit `fenv_hold` and `filter_decay`, which do not matter with the link on. |
| Template vs the template with the EQs off | bit-identical | The EQ at 0 dB is transparent. |
| Template vs sends removed | bit-identical | The sends start off. |
| Template vs duck removed | bit-identical | The duck is over before the next bass note (see the table). |
| Template vs master limiter off (drums muted) | bit-identical | The limiter is transparent below its ceiling. |
| Template vs compressor switched on at defaults | bit-identical | The compressor does nothing at its defaults on this bass. |
| Template, all those off, vs the template | bit-identical | The chain as a whole is inert for kick and bass without drums. |
| Template vs flat velocity 105 | -10.5 dB difference | Velocity is a real difference. |
| Template vs all channel volumes at 0 dB | -15.6 dB difference | Moves the bass by 3 dB (the audition has the bass at -3 too: not a difference between the two). |

## Table: each stage

Measured with the drums muted unless the row says otherwise.

| Stage | What it changes (measured) | For the user's rule (punch, no spill, clean sub) | Recommendation |
|---|---|---|---|
| EQ3 on each channel (0 dB) | Nothing: bit-identical | Neutral | Keep |
| Bass compressor (bypassed; threshold -18, ratio 3) | Nothing, on or off at defaults. Its detector reaches about -21 dBFS on this bass whose peaks are -6 dBFS, so it starts to act only below about -22 (a threshold of -28 takes about 3 dB off the note peaks) | Neutral at defaults. If the user switches it on expecting an effect there is none, and when lowered it takes the punch off the note's first milliseconds | Keep off. If it stays in the chain, say in its hint that it starts to act around -22 dB |
| Duck 3 dB from the kick (1 ms attack, 60 ms release) | Nothing in the roll: the first bass note starts one 1/16 (103 ms) after the kick, the duck has recovered by 61 ms | Neutral for the roll. Would matter for a gallop or any bass note within 60 ms of a kick | Keep |
| Sends to reverb and delay (off) | Nothing | Neutral | Keep off |
| Master limiter (-1 dBFS ceiling, 2 ms look-ahead, release 100 ms), drums muted | Nothing (peak -2.9 dBFS) | Neutral | Keep |
| **Master limiter, drums playing** | Without it the mix peaks at **+6.7 dBFS** (it would clip on any fixed-point path). With it the kick and bass bands are **1.7 to 2.1 dB lower** over 4 bars (sub: -17.1 to -18.8 dB; 60 to 120 Hz: -17.1 to -19.2 dB) and are pulled down in short dips at each snare and clap; the true peak of the result is +0.2 dBFS (the limiter holds the sample peak, not the inter-sample peak) | **Worse**: the kick and bass breathe with the drums, the opposite of the clean tempo-locked low end | Lower the drum channel. Drums at -12 dB (from -3) still need the limiter only on the rare accented hit; the kick and bass bands then lose 0.4 dB instead of 1.7 to 2.1 (proposal below) |
| Channel volumes (kick 0 dB, bass -3 dB, drums -3 dB) | Same as the audition for kick and bass | Neutral | Keep. The drums at -3 dB are the problem, not these two |
| Note velocity (pattern: bass first-of-beat 0.7, others 1.0, kick 1.0; audition: all 105/127 = 0.83) | The app is **+1.6 dB louder** (integrated), sample peak -2.9 against -4.6. The bass note changes shape: at full velocity the attack is 6.3 ms and the level at the end of the 25 ms hold is -3.0 dB under the note peak, against 9.2 ms and -6.3 dB at 105 (same parameters) | Mixed: louder by 1.6 dB is not worse by itself; a flatter, brighter note is less punchy | Judge by ear (file 4 against file 2). Keep the pattern's velocities unless the ear says otherwise |
| Bass parameters (template: cutoff 300, reso 0.35 default, env amount 1800 default, sustain 0.2 default, sync release 0.2; "rolling": 250, 0.4, 2200, 0.35, 0.25; "punchy": 200, 0.4, 3200, 0.1, 0.1 with sync decay 0.25) | Bass alone at the same velocity: the template's note reaches -3.0 dB at the hold's end (a flat topped note), rolling -7.4 dB, punchy -6.9 dB; time to -20 dB 19 ms (template), 25 ms (rolling), 22 ms (punchy); attack 6.3, 9.3, 7.9 ms; the band above 2 kHz is 1.5 dB higher (rolling) and 4 dB higher (punchy) than the template, 300 Hz to 2 kHz equal | **Template worse for punch**: a smaller filter sweep gives a flatter note. Rolling is the factory Sound the user liked | Make the template start from "Rolling (link)" |
| Spill into the next step | In every render (template, rolling, punchy, all variants) the last 5 ms before the next 1/16 are digital silence (exactly 0) | **Rule met everywhere**; the release is linear to zero at the step | Nothing to change |
| Drum Kit groove (hats on every 16th, snare, clap) | Adds, in the band above 2 kHz, a level of -26 dB (absolute) against -41 dB without: the hats are the loudest thing at the top. Integrated loudness is -13.0 LUFS with drums against -11.9 without (the limiter taking it back) | The kick and bass are not masked in the sub (the hats sit above), but the mix is no longer kick and bass | Out of the audition's scope; see the first row |
| Kick parameters | Template and audition are the same (the template's decay 0.12 is the module's default) | Neutral | Nothing |
| Kick note number (48 against 36) | Bit-identical | Neutral | Nothing |
| Mono, 16-bit and left channel of the audition files | The audition's WAVs are mono 16 bit; their peak normalisation only acts above 0.89 (they peak at about 0.59), so there is **no** loudness boost in the files | None | Nothing |

## Ranked differences

1. **The Drum Kit groove drives the master limiter** (about -2 dB on kick and bass on average, with short dips at snare and clap hits; the mix would peak at +6.7 dBFS without it). Only present when the drums play.
2. **The template's bass parameters** give a flatter note than "Rolling" or "Punchy" (hold-end level -3.0 dB against -7.4 or -6.9; less top end).
3. **Velocity 127 against 105**: +1.6 dB louder and a differently shaped note.
4. Nothing else. The chain (EQ, compressor, duck, sends), the kick pitch, the voice counts and the offline signal path are bit-identical to the audition, once the three above are matched.

## Proposal for the template's defaults

What a NEW song starts with (the template and `fx.ts` are not changed by this task; the user decides after listening):

- **Bass parameters = the factory "Rolling (link)" set**: `sync 1, attack 0.001, hold 0.025, reso 0.4, sync_decay 0.5, sync_release 0.25, sustain 0.35, cutoff 250, env_amount 2200, env_link 1` (the template today has only `cutoff 300, sync 1, hold 0.025, sync_decay 0.5, sync_release 0.2, env_link 1`, the rest being module defaults).
- **Drum Kit channel at -12 dB** (today -3 dB), so the limiter is not shaping kick and bass. By ear the hats and snare will sit lower; the second step, if the hats are then too quiet, is to lower the pads' accent gain instead of the whole channel.
- **Chain unchanged, and neutral already**: EQ at 0 dB, compressor bypassed, sends off, duck 3 dB, limiter -1 dB on the master. No effect starts in a state that changes the kick and bass.
- Velocities stay as the pattern has them (decision for the ear: files 2 and 4).

Rendered for the ears, all at the same integrated loudness (-13.5 LUFS) so loudness cannot decide, in `Download/creation-studio-parity-b16/` (copied from `apps/web/scripts/out/parity/ears/`):

| File | What it is |
|---|---|
| `1-audition-rolling.wav` | The audition's best bass ("rolling") |
| `2-app-template-as-is-kick-bass.wav` | The template as it is, kick and bass only |
| `3-proposal-kick-bass.wav` | The proposal, kick and bass only (differs from 2 only by the bass parameters) |
| `4-app-template-flat-velocity.wav` | The template with every note at the audition's velocity (isolates velocity) |
| `5-app-template-with-drums-as-is.wav` | The template with the Drum Kit, as the app plays it |
| `6-proposal-with-drums.wav` | The proposal with the Drum Kit at -12 dB |
| `7-audition-punchy.wav` | The audition's "punchy" |
| `8-app-chain-punchy-params.wav` | The app's chain with "punchy" values (the same sound as 7 apart from velocity) |

If 1 and 3 sound the same to the user, the engine is right and the difference was the parameter set. If 5 sounds worse than 2, it is the limiter and the drums. If 4 sounds better than 2, it is the velocity.

## Live path against the offline one (code reading only)

| Item | Verdict | Evidence |
|---|---|---|
| Live and offline use one engine and one compile | Same | `renderSongToFile` and the transport both call `compileSong` and `EngineCore`; `compileSong`'s `quality` option is ignored (`void opts`), so eco and hq are the same program |
| Values the page sends against the values the song holds | Same | `pushBound` sends `paramValue`: the stored value, else the descriptor's default, plus cables. The template has no cables or macros. The one static default in the page (`RACK_PARAMS.psybass.cutoff` 300) equals the module's own default |
| Sound defaults | Same | The factory Sounds equal the audition sets (null test below -180 dB); `apply_sound` replaces the instrument's parameters |
| `bpm` to the bass | Same | `songEvents` sends `bpm` at every window start, as the audition script does |
| Mono monitor | Same | Off by default (`useMonitor`: `mono: false`); and a centred kick and bass sum to the same signal |
| Dim | Same | Off by default; unity master gain (`monitorGain`) |
| Meters, level analyser, wake lock | Same | They read the output (an analyser is a tap on the node, only wired while a calibration runs); the wake lock is not in the audio graph |
| Gain after the engine | Same | The transport node goes straight to `ctx.destination` (through the optional mono gain at 1); no other gain node |
| Master limiter latency in live playback (2 ms) | Same (inaudible) | Documented in LABS §27: every path is delayed equally; export trims it |
| Drum Kit in the mix | Different (measured above) | The same in live and in render |
| Sample rate | Could not tell | The context asks for 48 kHz with `latencyHint: "playback"`; if the phone's output runs at another rate the browser resamples, which no offline file has |
| Real-time dropouts (render-ahead deadline, LABS §19) | Could not tell | Needs the phone: an underrun is a click or a gap the offline render never has. The page counts underruns (`underruns` in the audio store) |
| Speaker and Chrome output processing | Could not tell | Needs listening |

## What only a browser or the user's phone can settle

- Whether the song the user hears "in the DAW" is the plain template. If it is a saved song with Sounds applied, other pads, or a changed Drum Kit level, the table above applies to those values instead; the questions to ask are which song, and whether the drums were playing.
- Underruns on the phone while the song plays (the audio store's `underruns` counter would show them).
- Whether the phone's output sample rate is 48 kHz.
- The listening itself: files 1 to 8.
