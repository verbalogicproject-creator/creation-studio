# Four FX plugins: 3D Delay, Pro Gate, Pro Multiband, Auto-Pan (research for plan mode)

Written 2026-10-12 by a research worker. Scope: open-source references, licences, algorithms, a quality bar, parameter proposals and a lane plan, all fitted to this repo. No code was changed. Nothing was spent.

Claim labels: **ESTABLISHED** = read in our own code or docs, or in a source opened this session. **DIRECTIONAL** = from search summaries or general knowledge, not opened in full. **NOT_ESTABLISHED** = unknown, needs a decision or a measurement.

Corrections to what the brief assumed, found while checking sources:

1. **Faust `compressors.lib` is not one licence.** Per-function declarations (read from the raw file, 2026-10-12): `FFcompressor_N_chan`, `expander_N_chan`, `expanderSC_N_chan`, `limiter_lad_*`, `*_compression_gain_*` are `GPL-3.0-only`. `compressor_mono/stereo/lad_mono`, `limiter_1176_R4_*` are STK-4.3. **`xfer_ott` is MIT** (author David Braun). The file header says LGPL-2.1+ with the Faust exception, but the per-function lines win. A summary tool first told me "LGPL for all"; the raw file shows that was wrong. ESTABLISHED.
2. **ChowDSP is mostly GPLv3, not BSD.** In `chowdsp_utils`, the delay line, filters, EQ and compressor modules are GPLv3; only some utility modules are BSD. ESTABLISHED (repo page).
3. **Faust `misceffects.lib` `gate_mono`/`gate_gain_mono` are STK-4.3** (J. O. Smith) and `fi.crossover2LR4/3LR4/4LR4` are STK-4.3. So the gate and the crossover references are legally usable, though our own rule is still "write our own".
4. **The Stitch images are mock-ups**, not products (they carry an invented "Aurelia" brand). `delay.png` shows a "3D orbital" delay, which is probably where "3D delay" comes from.

---

## 1. Summary table

| Plugin (proposed id) | Recommended approach | Primary references and licences | Est. CPU (phone-core %, DIRECTIONAL) | Risk | Lane owner |
|---|---|---|---|---|---|
| **3D Delay** (`delay3d`) | New Faust module, ours. 4 taps with per-tap time/level/azimuth/distance; head-model spatialiser (ITD plus head-shadow filter, Brown-Duda style); feedback network with LP/HP, saturation and diffusion; tempo sync; duck. Reuses Space 3D's duck, diffusers and glide helpers (ours). | Brown & Duda 1998 and Woodworth (literature); JOS PASP delay interpolation; Dattorro 1997 (diffusion). Faust `fi`/`de` STK-4.3 helpers only. Closed commercial references (EchoBoy, Stitch mock) for UX only. | 2.5 to 4 | Medium: biggest parameter surface and the most face work; no new engine work | **Sol** (design-heavy: spatial model, feedback stability, 3D face) |
| **Pro Gate** (`progate`) | New Faust module, ours, built on the Pro Compressor's detector/lookahead pattern (fixed latency, moving detector). Schmitt hysteresis, hold, range, key filters, external key. Exposes `reduction` for the patch bay. | Our `procomp.dsp`; Smith's `gate_gain_mono` (STK, ideas); Giannoulis et al. 2012. **Not** `expander_N_chan` (GPL). x42/LSP/Calf gates are GPL/LGPL: ideas only. | 1 to 1.8 | Low to medium: DSP is small; the trigger port needs coordinator work | **Terra A** (compact, well-specified DSP; coordinator sets the port) |
| **Pro Multiband** (`promb`) | New Faust module, ours: 3 bands default (optionally 4), LR4 with allpass compensation, per-band downward plus upward, soft knee, per-band solo/bypass, OTT-style macro. Min-phase only in MVP. | `xfer_ott` (MIT, a fitted model; use for structure and constants only after review); `fi.crossover3LR4` (STK-4.3); our `crossover.dsp` (RBJ biquads, ours); Giannoulis 2012; LR crossover literature. **Not** FFcompressor (GPL). | 5 to 9 | **High**: highest CPU, over the 2.5% descriptor budget at 3 bands unless tuned; most DSP | **Sonnet** only if the coordinator lands `xover.lib` and `dyn.lib` first, else **Sol**. See section 2.3 |
| **Auto-Pan** (`autopan`) | Small Faust module, ours: tempo-locked LFO shapes, depth, width, phase offset, smoothing, three pan modes, M/S width mode. Needs a host-written beat position for bar-locked phase. A zero-DSP "Sound" version (LFO to Utility pan) is a fallback, not a replacement. | Constant-power pan law (SOS, Steinberg docs); our `modfx.lib` LFO and sync helpers; PanMan / PanShaper / ShaperBox as UX references only. | 0.3 to 0.8 | Low in DSP; medium in host plumbing (`beat` write) | **Terra B** (small, so it can carry the shared `beat` plumbing proposal and a shape editor face) |

CPU estimates are by analogy to measured phone-core figures in `LABS.md` (Pro Compressor 1.94, Delay 0.389, Space 3D 2.58, Phaser 2.27, Drive HQ 5.1 to 6.4). None is measured. They must be re-measured with `measure.ts` against the Pro EQ 0.1.0 reference, per CLAUDE.md.

Lane-owner reasoning in one line each: Sol takes the delay because it needs design judgement and a custom 3D face. Terra A takes the gate because the DSP is a narrow variant of a module we already shipped. Sonnet takes the multiband only with the shared libs pre-landed, because the DSP there is the most numerical work and the least ambiguous once the crossover is given. Terra B takes the auto-pan because it is small and touches host plumbing.

---

## 2. Shared foundations (read before splitting the lanes)

### 2.1 What the four share

| Piece | Used by | Where it lives today | Problem |
|---|---|---|---|
| Parameter glide (`glide`), `first`, `zero` flush, `sq()` | all | copy-pasted at the top of every `.dsp` (procomp, drive, space3d each re-declare them) | Four lanes will paste it four more times; harmless but noisy |
| Log/exp approximations `ln`, `expm` (Faust `log`/`exp` become JS imports) | gate, multiband (per-sample dB maths), maybe delay duck | inside `procomp.dsp` only | **Not in a `.lib`**: the multiband and gate lanes would each rewrite or copy them. Highest-value extraction |
| Envelope detector (peak/RMS, link, attack/release in dB domain, auto release) | gate, multiband, delay duck | `procomp.dsp` | Same |
| Fixed-latency plus moving-detector lookahead | gate, multiband (per band or global) | `procomp.dsp` (240 frames, detector reads at `240 - lookahead*48`) | The contract (descriptor latency, graph trims it) is already tested in INV-043 and INV-015; reuse, never reinvent |
| LR4 crossover with allpass compensation | multiband (3 bands), also P3.4c "keep lows", Wob W6b | `crossover.dsp` (RBJ biquads, `fi.tf2`, written by us) | Inside a `.dsp`, not importable. E16 in `docs/future/future-upgrades-emergent-insights.md` already says "write it once as a `.lib`" |
| Key/sidechain TPT high-pass and low-pass | gate, multiband (per-band SC optional), delay (duck key) | procomp: a one-pole high-pass written inline; Space 3D: wet cut filters | Need a TPT SVF pair with a Padé tan |
| Tempo sync table (`beats`, 0 to 10) | delay3d, autopan | duplicated in `delay.dsp`, `space3d.dsp`, `modfx.lib` (`mfx_beats`) | Three copies already. Auto-Pan must extend the enum (see 2.4) |
| Fractional delay read | delay3d (taps), autopan no | `delay.dsp` (linear interpolation with two-tap crossfade), Space 3D (allpass fractional) | Delay needs a better interpolator than linear for modulated reads (see 3D Delay section) |
| Meters/hidden bargraphs readable through ParamBridge and the patch bay | gate, multiband | procomp: `hbargraph("reduction[hidden:1]")` | The patch-bay source for `reduction` is limited to `COMP_TYPES` (see 2.5) |

ESTABLISHED for everything in the "where it lives" column (read in this session).

### 2.2 Who owns the shared libs: recommendation

**The coordinator lands a "foundation commit" before the four lanes start** (about half a day of coordinator or a short Sol `medium` chore, then verified by the coordinator). Contents:

1. `packages/synth-dsp/dsp/dyn.lib` (prefix `dyn_`): `dyn_sq`, `dyn_glide`, `dyn_zero`, `dyn_ln`, `dyn_expm`, `dyn_peakMeter`, `dyn_follow`, `dyn_attackRelease` (dB-domain 63.2% constants), and a `dyn_tpt_hp/lp(f)` pair. Lifted from `procomp.dsp` **without changing procomp's compiled output** (use the same golden technique as the vowel extraction in LABS §70: a pre-extraction compiled golden must stay sample-identical). Procomp itself may keep its inline copy until after the wave, so the lanes cannot disturb it.
2. `packages/synth-dsp/dsp/xover.lib` (prefix `xo_`): `xo_lr4lp(f)`, `xo_lr4hp(f)`, `xo_ap(f)`, `xo_split3(f1,f2)`, `xo_split4(f1,f2,f3)` with the allpass network for the lower bands, from `crossover.dsp`. `crossover.dsp` then imports it. A test: the three/four bands sum to the input's magnitude within 0.1 dB across 20 Hz to 20 kHz.
3. Scaffold registration so lanes never edit the same shared files (see 2.3).

Why not let one lane own them: the multiband lane needs `xover` and `dyn` on day one, and the gate lane needs `dyn` on day one. Making either lane wait for the other defeats the parallel plan. A coordinator-landed foundation is a small, reviewable diff.

If the coordinator prefers not to extract: fallback is each lane copies the 20 lines it needs into its own `.dsp` with a unique prefix, and the coordinator dedups after the wave. This works but costs one more refactor and risks four slightly different `ln` approximations (a bug class: the `ln` is range-reduced and has a measured floor of -12 dB relative to threshold, see procomp comment).

### 2.3 File-conflict map: scaffold commit

Every module touches the same shared files. The coordinator should pre-create **stubs** (module id reserved, empty `.dsp` that compiles, placeholder layout, `FACES` entry marked `auto`) in one scaffold commit:

| Shared file | What each module adds | Conflict risk if lanes do it |
|---|---|---|
| `packages/synth-dsp/scripts/facts.ts` | `PORTS[id]` (gate and multiband need a key port; multiband needs 3 or 4 band outputs only if exposed), `IMPORT_ALLOW[id]`, `LATENCY_PROBE[id]` | High (same maps) |
| `packages/synth/src/engine/events.ts` | `TEMPO_SYNCED` gains `delay3d`, `autopan` | High (one set literal line) |
| `packages/synth/src/engine/compile.ts` | `COMP_TYPES` gains `progate`, `promb` (the `reduction` meter source) | Medium |
| `packages/plugin-ui/src/manifest.ts` | one `FACES` entry plus a tint in `TINTS` | High |
| `packages/plugin-ui/src/layouts/index.ts`, `effects.ts` | layout export and the effect param lists | High |
| `apps/web/src/pages/Synth/` presets file and `layouts.ts` re-export | preset registration | Medium |
| `apps/web/public/wam/<id>/descriptor.json` | generated by the build | Low per module; the full build touches other descriptors, so lanes must restore them (README rule) |
| `LABS.md` | one section per lane | Low if sections are numbered up front (reserve §103 to §106) |

Only the coordinator changes `packages/synth/src/schema/**`, `commands.ts` and `validate.ts` (CLAUDE.md). None of the four plugins needs a schema change **unless** the `meter` source kinds are extended (2.5): that would be a coordinator change in `schema/bay.ts` plus `compile.ts`.

Each lane then owns: its `.dsp`, its test file, `packages/plugin-ui/src/<id>/` (face), its layout file, its preset file, its `scripts/audition-<id>.ts`, its LABS section. Nothing else.

### 2.4 Host plumbing the auto-pan and the delay's orbit need: a beat position

Today the host writes **only `bpm`** (`events.ts` `TEMPO_SYNCED`, written at the start of each window and at each tempo point; the Delay README comment says the same). A module that syncs an LFO to the tempo knows the rate but not where it is in the bar. `modfx.lib` phase is free-running from instance start (`mfx_phase`), which is fine for a phaser but **wrong for a pan that should hit hard left on the downbeat**. ESTABLISHED.

Proposal (coordinator, small): write a hidden `beat` parameter (beats since song start, a float, with `rampFrames: 0`) in the same `songEvents` loop, at each window start, seek and tempo point, for units in a new `BEAT_SYNCED` set. The module integrates `bpm/60/SR` per sample from the last written `beat`. Seeks and loops already restart the window, so phase is restored. This also gives the 3D delay an orbit that starts in the same place every bar, and future LFO-in-effect modules a way to lock. Cost: one more event per window per unit. Risk: float precision of `beat` after hours (use a double or write `beat mod 64` plus cycle length; mark as a lane detail). DIRECTIONAL until the coordinator reads `events.ts` lines 230 to 250 for how seeks emit.

If the coordinator declines this change, Auto-Pan ships with a "free" rate and a "sync" rate whose phase starts at instance start: acceptable but audibly off-grid after a seek. Open question 1 in section 8.

### 2.5 The patch-bay port for the gate and the multiband

The patch bay already has a `meter` source with `ref: "level" | "reduction"`; the engine reads a unit's `reduction` bargraph for module types in `COMP_TYPES` (`compile.ts` line 180, `bay.ts` line 442). ESTABLISHED. So:

- **Gate**: name its bargraph `reduction` (1 minus gain, as in procomp), and add `progate` to `COMP_TYPES`. Then "gate openness" is the **inverse** of that source: an existing cable with reversed range (`min`/`max` swapped) gives openness without any schema change. A gate "trigger" (a rising-edge pulse) is the transient-trigger idea of P3.4c; the engine's envelope-follower modulator already listens to a **strip** level, not to an insert's output. So the cheapest real feature is: gate `reduction` as a source (works today after one set edit) and, later, a per-gate `open` hidden bargraph plus a `ref: "gate_open"` source (schema change, coordinator, v2).
- **Multiband**: three or four band reductions. The `meter` source has no per-band selector. MVP: one combined `reduction` (the largest band reduction, or the mean) so cables work; per-band bargraphs `gr_low`, `gr_mid`, `gr_high` are hidden, read by the face via ParamBridge only (like procomp's input/output meters). A per-band cable source needs a schema change (`ref` open string or `band` field): v2, coordinator.
- **Auto-Pan**: no output port needed. As a **target**, every param with a spec is already a cable port (rate, depth, width, phase), so the LFO modulator, the shape source and note sources can already modulate it. ESTABLISHED (CLAUDE.md "every parameter with a spec is a port").

---

## 3. 3D Delay (`delay3d`)

### 3.1 What we already decided

- `docs/design/plugins/reference/delay.png`: Stitch mock "Pro-Delay: 3D spatial echo matrix and tape modeler": a 3D orbital view of taps around a listener; trajectories (circle, Lissajous, spiral, pendulum); orbit rate and elevation; Doppler depth; spatial spread; air loss; binaural crossfeed; tape drive, bias, wow; lo/hi cut; diffusion; dry/wet; dynamic ducking; dual decoupled L/R time; sync. The README says these images are **inspiration only**; the DSP must be ours and every shown control must be real (T23: "faces must show only real parameters"). ESTABLISHED.
- `docs/synth/plans/wavetable-psyfx-2026-10-12.md` RV track: RV2 = image-source early reflections in TypeScript plus directional encoding; **RV3 = binaural: virtual-speaker decode with baked SADIE II or HUTUBS HRIRs (licence re-read at that point), partitioned FFT, headphone mode, target under 8%**. The delay's spatial stage and RV3 are the same family. ESTABLISHED.
- The existing `delay.dsp` 0.1.0 (send delay: stereo/ping-pong, LP and HP in the loop, 2 s, two-tap crossfade on time change, sync enum 0 to 10, `bpm` hidden). It stays. `delay3d` is a **new module id**, not a replacement. ESTABLISHED.
- No document yet says "3D Delay" as a plan item (grep found none outside the Stitch folder). The user's request is the first definition. NOT_ESTABLISHED: whether the user wants an actually binaural delay (headphones) or "wide, spatially placed taps over speakers" (an ITD/ILD/level model that survives speakers). This is open question 2.

### 3.2 What it is (proposed definition)

A tempo-synced multi-tap delay in which each echo is **placed** in a virtual space (azimuth, distance, optional elevation), with a feedback network that sums the taps, filters and saturates them, optionally diffuses them and ducks them under the dry signal. Three differences from `delay`:

1. Taps are spatialised by a head model, so a tap at +60 degrees arrives about 0.5 ms earlier and about 3 to 6 dB brighter in the right ear. It translates to speakers as width and depth, and to headphones as externalisation.
2. Tap positions can orbit (a slow LFO or a sync-locked path), which makes the echoes move.
3. The loop is shaped (saturation, tone, diffusion, wow), so it can sound like tape or like clean digital.

### 3.3 Feature list

| MVP | v2 |
|---|---|
| 4 taps. Per tap: time (sync note value or ms), level, azimuth (-90 to +90), distance (0 to 1) | 6 to 8 taps; elevation (pinna shelf and notch) |
| Spatialiser: ITD (Woodworth), head-shadow one-pole/one-zero per ear, distance attenuation and air-absorption low-pass | Replace head model with the RV3 HRIR convolver (native) in headphone mode |
| Feedback with LP, HP, saturation (`tone` and `drive`), 2 allpass diffusers, feedback matrix choice (ping-pong, circular, parallel) | Tape wow and flutter with its own LFO and sync; freeze |
| Orbit: azimuth modulation with LFO (rate sync or Hz, depth), shape sine or triangle | Lissajous and pendulum paths; Doppler on distance orbit (small pitch) |
| Duck (dry-driven, as in Space 3D); `mix`, `level`; dry exact at `mix=0` | Stereo "dual" times; swing |
| Clean tempo change (the two-read crossfade of `delay.dsp`) | Per-tap filters |

### 3.4 Parameters (proposal; names become permanent IDs)

Fixed taps use numbered names so the layout stays regular.

| Name | Range | Unit | Default | Note |
|---|---|---|---|---|
| `bpm` | 20 to 400 | BPM | 145 | hidden, host-written (like `delay`/`space3d`; psy default 145 as Space 3D) |
| `beat` | 0 to 1e6 | beats | 0 | hidden, host-written if section 2.4 is accepted |
| `sync` | 0 to 10 | enum | 4 | 0 = ms; same meaning as `delay` 0 to 10 (do not change) |
| `time_ms` | 1 to 2000 | ms | 375 | used when `sync` = 0 |
| `tap_count` | 1 to 4 | int | 4 | smooth gate per tap, 10 ms glide (like `stages` in modfx) |
| `tap1_mult` .. `tap4_mult` | 0.25 to 4 | x | 1, 2, 3, 4 | multiplier of the base time, in steps of 0.25 so taps stay on grid |
| `tap1_level` .. `tap4_level` | -60 to 0 | dB | 0, -3, -6, -9 | |
| `tap1_az` .. `tap4_az` | -90 to 90 | deg | -60, 60, -30, 30 | azimuth |
| `tap1_dist` .. `tap4_dist` | 0 to 1 | | 0.2, 0.3, 0.5, 0.7 | distance: level and air absorption |
| `feedback` | 0 to 0.95 | | 0.45 | same cap as `delay` |
| `fb_route` | 0 to 2 | enum | 0 | 0 ping-pong, 1 circular (tap n feeds n+1), 2 parallel |
| `fb_lowpass` | 500 to 20000 | Hz, log | 6000 | name kept from `delay` |
| `fb_highpass` | 20 to 2000 | Hz, log | 120 | |
| `drive` | 0 to 1 | | 0 | loop saturation |
| `tone` | 0 to 1 | | 0.5 | tilt of the saturation |
| `diffusion` | 0 to 1 | | 0 | two allpasses in the loop |
| `spread` | 0 to 2 | x | 1 | scales all azimuths (0 = mono centre, 2 = exaggerated, clipped at +-90) |
| `orbit_depth` | 0 to 90 | deg | 0 | |
| `orbit_rate` | 0.02 to 8 | Hz, log | 0.3 | |
| `orbit_sync` | 0 to 10 | enum | 0 | 0 = free Hz |
| `wow` | 0 to 1 | | 0 | small time modulation (v1 may leave out; if included it needs an interpolator, see 3.5) |
| `duck` | 0 to 1 | | 0 | |
| `duck_release` | 20 to 2000 | ms, log | 250 | |
| `width` | 0 to 2 | | 1 | mid/side width on the wet |
| `mix` | 0 to 1 | | 0.3 | |
| `level` | -40 to 6 | dB | 0 | as `delay` |

A `mix` and an exact-dry contract match Pro Compressor and FX0 effects (E15). Note: `delay` is a 100% wet send with `level`; `delay3d` as an insert needs `mix`. The face should say so. Open question 3: insert, send, or both (a `mode` is possible but adds a param for what a `mix` of 1 already gives).

### 3.5 DSP design

- **Delay read**: `delay.dsp` uses linear interpolation (`x@int(d)*(1-f) + x@(int(d)+1)*f`) and a two-read crossfade for time changes, which avoids pitch artefacts and clicks but linear interpolation lowpasses audibly at fractional positions (a one-pole-like loss above about fs/8 at f = 0.5). For static taps on a tempo grid, that is acceptable. For the modulated reads (orbit does not move the time; **wow does**), use a third-order Lagrange or an allpass (Thiran) interpolator. Lagrange: flat at low frequencies, high-frequency rolloff, no transients on modulation. Allpass: flat magnitude, but modulating it produces transients and needs care. Sources: JOS PASP "Delay Line Signal Interpolation"; Laakso, Välimäki, Karjalainen, Laine, "Splitting the Unit Delay", IEEE SPM 13(1), 1996. Faust's `de.fdelay3`/`fdelay4` (STK-4.3, Lagrange) exist; check the compile imports (these are pure Faust). Recommendation: **time changes through the existing two-read crossfade (ours); wow through `fdelay4` or a cubic read; nothing through an allpass**. DIRECTIONAL until measured.
- **Spatialiser per tap** (a function `d3_place(az, dist, x) : (l, r)`): Woodworth ITD, `itd = (a/c) * (sin(az) + az)` for azimuth in radians with head radius `a` about 8.75 cm and `c` 343 m/s (about 0.66 ms at 90 degrees). Implement as a small fractional delay on the **far** ear only (0 to 32 samples at 48 kHz) using the same read machinery. Head shadow: a one-pole low-pass on the far ear whose cutoff falls with azimuth (about 20 kHz at 0 degrees to about 3 to 5 kHz at 90, plus a few dB loss), as in Brown and Duda's 1-pole 1-zero model. Distance: gain `1/(1 + k*dist)` and a high-shelf or one-pole low-pass for air absorption. Smooth all of these with 10 to 30 ms glides (a jump in ITD is a click). ITD/ILD from a head model survives speakers as width; the perceptual spatial effect on headphones is DIRECTIONAL (literature: Brown & Duda 1998, ESTABLISHED as a paper's existence, abstract read via search summary only; the 20 kHz to 3 kHz numbers are my estimate, not the paper's).
- **Feedback network**: a 4-tap bus feeding back through `fb_route`. For `ping-pong` the existing `delay.dsp` loop (left feeds right through the filters) is the reference. All feedback gains capped at 0.95 and the whole loop bounded by a soft limit at about +-4 (the `mfx_clip` and ±0.95 return in modfx). Denormal and underflow handling: `-ftz 2` plus the explicit `1e-25` floor from Space 3D (LABS §75) and Drive's output flush (LABS §102): copy the pattern.
- **Saturation**: reuse the Drive character that already exists in `drive.lib` rather than a new shaper. Note that Drive HQ is 4x oversampled and costs 5 to 6% phone-core, far too much for a loop. Use a cheap non-oversampled soft clipper (a `tanh` rational approximation, or ADAA-1 "Soft" from `drive.lib`) and accept mild aliasing at high drive; the loop's own low-pass reduces it each pass. Flag it in LABS. DIRECTIONAL.
- **Diffusion**: two Schroeder allpasses (coefficients 0.5 to 0.7) at prime lengths, as the four input diffusers in Space 3D; same code, ours. Reference: Dattorro 1997 (CCRMA, "Effect Design Part 1").
- **Duck**: copy Space 3D's dry-peak follower (5 ms attack, glided release) and apply to the wet. Ours.
- **Orbit**: azimuth offset = `orbit_depth * lfo(phase)`, per tap with a phase offset `k/N`, so the taps chase each other. The phase locks to `beat` (2.4) when `orbit_sync > 0`.
- **Sync switching**: when `sync` or `bpm` changes, the two-read crossfade makes it click-free (existing, tested in `delay`).
- **Latency**: 0 (an effect with no dry path, like `delay`); but if `mix < 1` the dry path is not delayed, so latency stays 0. Record it as 0 in `LATENCY_PROBE` like `delay` (probe with `sync: 0`, `time_ms: 5`, wet only). The graph engine then does nothing special.

### 3.6 Ports

`in` stereo, `out` stereo. No key. (A duck key from another strip is a v2: `key` port as in procomp, so the delay ducks under the **kick** rather than its own dry. Worth asking the user: for psytrance, ducking under the kick through the existing external-key mechanism may be more useful than self-ducking.) Every param is a target port. No meter outputs in MVP (optional hidden `orbit_az1..4` bargraphs for the 3D face to draw the actual current positions through ParamBridge, as procomp does for its meters).

### 3.7 References

| Source | Licence | Use |
|---|---|---|
| Our `delay.dsp`, `space3d.dsp` | ours | Base loop, crossfade, duck, diffusers |
| JOS, Physical Audio Signal Processing, "Delay Line Signal Interpolation" (dsprelated.com) | text; no code taken | Interpolator choice |
| Laakso et al. 1996 | paper | Fractional delay theory |
| Brown & Duda 1998 | paper | Head-shadow filter structure |
| Dattorro 1997 | paper | Diffusion |
| Faust `delays.lib` (`fdelay1..5`, author J. O. Smith; file declares per-function licences, header LGPL with the Faust exception) | STK-4.3 / LGPL+exception: OK in compiled output | Interpolating reads, if used |
| Calf Vintage Delay, LSP Delay/Art Delay, x42 plugins, Surge XT delay, Vital delay | LGPL-2.1, LGPL3, GPL, GPL3, GPL3 | **Ideas only.** Do not read-and-port |
| SADIE II HRTF | Apache-2.0 (per search result; verify against the dataset's own licence file) | RV3 only, v2 |
| HUTUBS HRTF | CC BY 4.0 (per search result) | RV3 only; attribution required in-app |
| Soundtoys EchoBoy | closed | Feature bar only (styles, saturation, diffusion, ducking, rhythm) |
| Valhalla Delay, Ultratap | closed | Feature bar only |

### 3.8 Quality bar and tests

Measurable, in our test style (offline engine, no pinned measured numbers; goldens only on purpose):

1. **Exact dry at `mix = 0`** (bit-for-bit, including tiny samples), as procomp/space3d tests do.
2. **Tap timing**: an impulse yields echoes at exactly `beats*60/bpm*SR` samples (plus 1 per loop pass, as `delay.dsp` documents) for every `sync` value at three tempos; fractional positions within 0.05 sample for Lagrange.
3. **ITD/ILD direction and bounds**: a tap at +60 degrees: right ear earlier than left by an amount between 0 and 0.7 ms; left level below right; at 0 degrees L equals R exactly; mono-sum of the wet is within a stated bound (azimuth-dependent comb is a known cost: report it, do not hide it).
4. **Feedback stability**: 60 s at feedback 0.95, every route, saturation maximum, noise input: finite, no subnormals, bounded peak (pattern from LABS §75 and §102 tests).
5. **Click-free**: sweeping `time_ms`, `sync`, `bpm`, `tap*_az`, `orbit_depth`: maximum adjacent-sample delta of the output is bounded relative to the input's own delta (pattern: "mfilter mode crossfade has a bounded sample delta", LABS §70).
6. **Duck**: with a loud dry input, the wet level falls by at least a stated amount and recovers within the release.
7. **Latency probe**: descriptor latency equals measured (the existing `LATENCY_PROBE` mechanism).
8. **No audio-rate JS math**: `count-imports.ts delay3d` finds only control-rate `exp/pow/tan`; the build fails otherwise.
9. **Denormal CPU test**: a 60 s silent tail costs within about 10% of its median (LABS §75 showed 7.1%).

Aliasing: the saturation in the loop is the only nonlinear part. State the aliasing bar honestly: no aliasing claim for `drive > 0` (Drive's -60 dBc bar is for Drive); measure and log it.

### 3.9 Auditions (renders for the user, solo the processed source; measure against bypass, per the audition-renders memory)

1. 145 BPM psy bass 1/16 stab, dotted 1/8 ping-pong, `spread` 0, 1 and 2.
2. Same with orbit on (Lissajous-free first version: sine, 1 bar).
3. Lead stab, four taps with different azimuths, feedback 0.6, diffusion 0 and 0.7.
4. Ducked under a kick (self-duck on, then key-duck if v2).
5. Tempo-change render (120 to 145 across a bar) to hear the crossfade.
6. Mono-sum check render: mono sum of wet versus stereo (the cost of ITD).

### 3.10 Face sketch

Custom face (`packages/plugin-ui/src/delay3d/`): a **top-down listener view** (a circle with a head icon; four draggable tap nodes on a polar grid: angle = azimuth, radius = distance; colour = level; node size = feedback share), with a time ruler beneath showing the tap times on the beat grid (the ruler's ticks are the bar's grid at the module's `sync` and `bpm`, read through ParamBridge). Below: plates "Time & taps", "Loop" (feedback, route, LP/HP, drive, tone, diffusion), "Space" (spread, orbit depth/rate/sync, width), "Output" (duck, mix, level). **Every control shown is a real parameter** (T23 rule). Elevation and Doppler must not be drawn until they exist. Drawing taps by drag writes `tap*_az` and `tap*_dist` through gestures (begin/set/commit = one undo step). The face needs the same SAG ids as every kit control (`kit/sag.ts`) and a pointer-capture-safe drag.

### 3.11 Presets (insert, `mix` shown)

- "Psy dotted ping" (1/8 dotted, ping-pong, fb 0.45, LP 5 kHz, spread 1).
- "Wide stab trail" (1/4 tap, azimuths +-70, diffusion 0.4, duck 0.4).
- "Tape orbit" (1/8, drive 0.3, wow 0.2, orbit 25 degrees at 1 bar sync).
- "Kick-ducked dub" (feedback 0.75, HP 200, duck 0.7).
- "Mono-safe room echo" (spread 0.3, short 1/16, diffusion 0.6).
- "Triplet cascade" (1/8T, circular route, 4 taps at 1, 2, 3, 4).
- "Slapback centre" (1 tap, 90 ms free time, azimuth 0).
- "Huge spiral" (feedback 0.85, HP 300, diffusion 0.8, orbit on) for FX tails.

### 3.12 CPU

Delay today is 0.389 phone-core. Four taps with a two-ear read each is 8 fractional reads plus 8 one-poles for shadow plus the loop filters, two allpasses, saturation, duck: **about 2.5 to 4%** (DIRECTIONAL). The two-read crossfade doubles the reads. If it exceeds the budget, cut order: per-tap shadow filters to one shared per ear, diffusion to one allpass, `tap_count` default 3.

### 3.13 Open questions (for the user)

1. Headphone-binaural or speaker-safe? (Changes whether v2 is the HRIR convolver.)
2. Insert, send or both?
3. Taps: fixed 4, or up to 8 from the start?
4. Does "3D" need elevation in MVP? (I recommend no: the cues are weak with a head model and need HRIRs to be honest.)
5. Self-duck only, or a key port for ducking under the kick?
6. Do you want the existing `delay` also upgraded (shared lib) or left alone? (Recommend left alone.)

---

## 4. Pro Gate (`progate`)

### 4.1 What we already decided

- T23 in `docs/future/future-upgrades-emergent-insights.md`: Stitch's Gate maps to "the transient trigger" (P3.4c); **"the Gate is not planned as its own module yet"**. So a gate module is a new decision by the user's request. ESTABLISHED.
- P3.4c in `docs/reviews/implementation-plan-2026-10-11.md` line 157: engine and patch-bay work: a note-triggered ADSR/decay modulator, Envelope Follower upgrades **(a detector band and a transient trigger mode that retriggers LFOs and shapes)**, recipes. Status: **not started** (HANDOFF, plan line 12). The gate's trigger output and P3.4c's transient trigger overlap: a gate can be the detector that retriggers LFOs. ESTABLISHED.
- `docs/design/plugins/reference/gate.png`: the Stitch mock "Pro-Gate: precision transient and spectral expander": threshold, hysteresis, floor GR, ratio ("1:inf Gate"), hold, attack (10 us), release with decay curve (lin/exp/log), transient punch, look-ahead (0 or 2.5 ms), side-chain trigger (INT/EXT/MIDI), listen filter, SC high-pass and low-pass with slopes, GR meter, gate/ducker invert, dry/wet, a time-domain display with envelope and the open/close threshold lines, "Schmitt-trigger symmetrical loop". Inspiration only. ESTABLISHED.
- Procomp 0.1.0 is the shipped sibling: fixed 240-frame latency, detector moves with `lookahead`, key input port, `key_on`, `listen`, `sc_hp`, stereo link, dB-domain time constants, reduction meter explicitly zero on silent audio, and a pewter face. ESTABLISHED (`procomp.dsp`, LABS §97).
- Drum Kit choke groups exist (INV-035), unrelated to gating.

### 4.2 Feature list

| MVP | v2 |
|---|---|
| Downward expander/gate: threshold, **hysteresis** (Schmitt: open above `threshold`, close below `threshold - hysteresis`), `range` (floor, -inf to 0), ratio (1:1 to infinity), knee | Program-dependent attack/release (as FabFilter Pro-G markets it) |
| Attack, **hold**, release (dB-domain 63.2% constants like procomp) | Release curve shape (lin/exp/log) |
| Lookahead 0 to 5 ms with fixed graph latency (procomp's contract) | Lookahead up to 10 ms |
| Key: internal or external (`key` port), key high-pass and low-pass, key listen | Key MIDI trigger (notes already feed the engine: needs host plumbing) |
| Stereo link, M/S mode off in MVP | M/S processing |
| `reduction` meter to the patch bay | `gate_open` source and edge pulse (P3.4c overlap) |
| Mix, makeup/output | Ducker invert (upward expansion, "duck") |
| Exact dry at `mix=0` | |

### 4.3 Parameters (proposal)

| Name | Range | Unit | Default | Note |
|---|---|---|---|---|
| `threshold` | -80 to 0 | dB | -40 | same name and unit as procomp |
| `hysteresis` | 0 to 24 | dB | 4 | close = `threshold - hysteresis` |
| `range` | -80 to 0 | dB | -60 | -80 behaves as full mute (the face labels it "off") |
| `ratio` | 1 to 20 | | 20 | expander ratio; 20 is gate-like; the `limit` switch pattern of procomp may be reused as `hard` |
| `knee` | 0 to 12 | dB | 2 | |
| `attack` | 0.05 to 50 | ms, log | 0.5 | |
| `hold` | 0 to 500 | ms | 40 | |
| `release` | 5 to 2000 | ms, log | 120 | |
| `lookahead` | 0 to 5 | ms | 1 | as procomp; fixed latency |
| `detector` | 0 to 1 | | 0 | peak to RMS, as procomp |
| `sc_hp` | 0 to 1000 | Hz | 0 | key high-pass; 0 = off |
| `sc_lp` | 1000 to 20000 | Hz, log | 20000 | 20000 = off |
| `listen` | 0 or 1 | switch | 0 | key listen |
| `key_on` | 0 or 1 | | 0 | hidden, set by the engine like procomp |
| `stereo_link` | 0 to 1 | | 1 | |
| `makeup` | -12 to 12 | dB | 0 | |
| `mix` | 0 to 1 | | 1 | |

Plate layout mirrors `PROCOMP_LAYOUT`: Threshold, Timing, Detector, Output.

### 4.4 DSP design

- **Gain computer with hysteresis.** A state machine updated each sample on the detector level `L` (dB): `open` becomes 1 when `L > T`, becomes 0 when `L < T - H`. The static target gain is `0 dB` if open, otherwise `range` (or the downward-expander line `-(1 - 1/ratio...)` as a soft knee between the two thresholds). Smooth the resulting target gain in dB with attack/release poles (attack when moving toward open, release when moving toward closed), and apply **hold** by a counter that restarts while `L > T - H`. This follows the usual gate model: open threshold, close threshold, hold, release (sources: the search results on gate design, e.g. g8-gate docs and Logic's gate docs, DIRECTIONAL; the Schmitt state machine itself is textbook). In Faust: the state machine is a `loop ~ _` with `select2`; the hold counter an integer counter reset by the open condition.
- **Smoothing and zipper noise.** The gain in dB is smoothed (no hard jump on open/close even at 0.05 ms attack: a 0.05 ms attack still has an exponential approach). Convert dB to linear with `dyn_expm` (never `exp` per sample; procomp's header comment shows the 5-squarings trick and the import allow-list enforces it).
- **Lookahead.** Copy procomp: main audio delayed 240 frames; detector reads `240 - lookahead*48` frames, so changing lookahead never changes reported latency. Set `latency: 240` and reuse the graph trim (INV-015 tests). Frame latency is fixed at other sample rates, like the limiter (documented caveat).
- **Key.** `key` stereo audio input with `role: "key"` in `PORTS`, `key_on` hidden, high-pass as TPT one-pole (`dyn_tpt_hp`), low-pass the same. A 12 dB/oct pair is a v2 if the one-pole's 6 dB/oct is too gentle for kick-keyed work; ask the user.
- **Detector choice.** Peak with dB-domain follower by default (fast and predictable for gates), RMS available through `detector`. Gate-specific: the detector should have a **short peak release** (a few ms) so `hysteresis` is not chattered by waveform ripples at low frequencies (a 40 Hz sine crosses the threshold twice per cycle with a pure peak detector and no smoothing). Test for it (below).
- **Range at -80.** Defines full mute, but the exact value must be a multiplication by exactly 0 only at `range == -80` (the face shows "off"); otherwise the tail never reaches true zero and the denormal flush must handle it.
- **Gate vs expander.** The same curve: `ratio = 20` is a gate in practice; the `hold` and `hysteresis` apply to both.

### 4.5 Ports

`in` stereo, `key` stereo (role key), `out` stereo (same as procomp). Output meter: `reduction` hidden bargraph = `1 - gain` (zero when main audio silent, as procomp), `input_level`, `output_level` hidden as procomp. Patch bay (2.5): add `progate` to `COMP_TYPES` so `meter.reduction` works; a cable with reversed `min`/`max` turns "gate closing" into "gate open". The engine reads bargraphs once per block, which is fine for a modulation source (block rate about 2.7 ms at 128 frames). Gate-open edge pulse source: v2, coordinator and schema.

### 4.6 References

| Source | Licence | Use |
|---|---|---|
| Our `procomp.dsp` | ours | Detector, lookahead, key, meters, face pattern |
| Faust `misceffects.lib` `gate_mono`, `gate_gain_mono` (J. O. Smith) | STK-4.3 | Idea of a "raw gate then follower"; it has hold but no hysteresis |
| Faust `compressors.lib` `expander_N_chan`, `expanderSC_N_chan`, `peak_expansion_gain_*` | **GPL-3.0-only** | **Do not use** |
| Giannoulis, Massberg, Reiss, JAES 60(6), 2012 | paper | Soft knee, dB-domain smooth detector; the same maths applied as expansion |
| LSP Gate/Expander plugins | LGPL-3.0-or-later | Ideas only (feature checklist: hysteresis, hold, SC filters, lookahead, multiband gate) |
| Calf Gate, Sidechain Gate, Multiband Gate | LGPL-2.1-only | Ideas only |
| x42 plugins (e.g. gate/limiter family) | GPL | Ideas only (not opened this session; DIRECTIONAL) |
| Airwindows gates (`Gatelope`, others) | MIT (repo licence; copyright holder not shown on the fetched page) | Allowed to read and port. Style is idiosyncratic and not tuned for our dB-domain detectors; take ideas, not code |
| FabFilter Pro-G | closed | Feature bar: six algorithms, upward expansion/ducking, range, hold, knee, lookahead up to 10 ms, external SC with filter, MIDI trigger, mono/stereo/MS, program-dependent timing (as marketed) |

### 4.7 Quality bar and tests

1. **Exact dry** at `mix = 0` and, with `range = 0 dB` and `makeup = 0`, bit-for-bit pass-through of the delayed main (after the fixed 240-frame latency).
2. **Latency**: descriptor latency equals measured impulse latency; `lookahead` changes do not change it (procomp's INV-043 tests: arbitrary chunk sizes 17/128 identical).
3. **Hysteresis**: a ramp signal moving slowly around the threshold: the number of open/close transitions is exactly 1 with `hysteresis >= 3 dB`, and greater than 1 (chatter) with `hysteresis = 0` and a noisy signal. Asserts structure, not numbers.
4. **Hold**: after a burst ends, the gate stays open for `hold` ms plus a tolerance of one block, then closes.
5. **Lookahead preserves the onset**: a sharp onset (1 ms attack, above threshold) enters the output at full level with `lookahead >= 1 ms` and `attack <= 1 ms`; with lookahead 0 the first samples are attenuated. (Contract, not a pinned value.)
6. **Range**: closed-gate attenuation equals `range` within 0.1 dB at steady state; `range = -80` produces exact zero (and no subnormals).
7. **Key filter**: with `sc_hp` high, a low-frequency-only key does not open the gate; with `key_on` set, an external key drives it irrespective of the main level; reduction meter stays zero on silent main audio (the LABS §67 trap).
8. **Click-free parameter changes**: threshold/range/attack sweeps do not produce adjacent-sample jumps beyond the bound from the signal itself.
9. **60 s extremes** finite, normal-or-zero, no subnormals in a 60 s silent tail (the INV-043 and LABS §102 pattern).
10. **No audio-rate JS math** (allow-list in `IMPORT_ALLOW`).

### 4.8 Auditions

1. 16th hi-hat bleed on a kick loop; gate at the kick off-beats (hysteresis 0 versus 6 dB).
2. Psy bass with a rolling 16th pattern and a long release tail: gate as a rhythmic chop with `range = -30`.
3. Gate keyed from a kick on a pad (external key), release 200 ms: a "trance gate" pump.
4. Reverb return gated by the dry (needs the key source routed): classic gated reverb at 150 ms hold.
5. Lookahead 0 versus 3 ms on a snare: onset preservation.

### 4.9 Face sketch

Pewter or graphite custom face (new tint, e.g. `progate: "#4A4E46"` or reuse `procomp`'s family so the pair look related). A scrolling **time-domain strip**: input envelope (thin line), the open and close threshold lines (the hysteresis band drawn as a stripe), the gain curve filled below, hold shown as a flat segment. A transfer-curve inset (steady-state quadratic knee between `range` and 0 dB), as procomp plots its steady curve. Controls in four plates as `PROCOMP_LAYOUT`. A big **open/closed lamp** driven by `reduction`. Only real controls shown (no "transient punch" from the mock: it is not a feature of ours unless we build it; mark in the face brief).

### 4.10 Presets

"Hat de-bleed" (hys 6, hold 30, rel 80), "Kick tight" (range -40, attack 0.1, rel 60), "Trance chop" (key on, range -50, hold 0, release 40), "Gated verb" (hold 150, release 20, range -80), "Noise floor" (range -12, ratio 2, soft), "Psy bass cut" (hold 20, release 30, key HP 80), "Drum room" (range -20, release 300), "Sub safe" (key LP 250: only low content opens it).

### 4.11 CPU

Procomp is 1.94 phone-core including RMS and auto release. A gate without auto release, with two key filters and a hysteresis state machine should be **about 1 to 1.8%** (DIRECTIONAL).

### 4.12 Open questions

1. Does the gate trigger need to be a **source on the patch bay** now (a cable from "gate open" to an LFO retrigger), or is `reduction` enough for MVP? This decides whether the coordinator touches `schema/bay.ts` before the wave.
2. MIDI/note trigger (open on the played note): in or out of MVP?
3. Should the gate also be a ducker (upward expansion), and share the Pro Gate face with a toggle, or ship as a preset?
4. Is the 6 dB/oct key filter enough, or 12 dB/oct needed?

---

## 5. Pro Multiband (`promb`)

### 5.1 What we already decided

- **W6b OTT**: "3-band LR4 up/down compressor, written by us (not Faust `compressors.lib`, GPL), as Squash inside the Wob and as a bus insert; shares the Stage C crossover"; owner Sol; after W6a (`docs/reviews/implementation-plan-2026-10-11.md` line 234). Wob research line 74: "Do not use Faust `compressors.lib` (marked GPL-3.0-only); write OTT from LR4 crossovers ourselves." ESTABLISHED. (Refinement from this research: `xfer_ott` specifically is MIT, the rest of the file mostly GPL.)
- **E16**: one LR4 crossover as a `.lib`, four users: Pro Filter "Keep lows" (P3.4c), OTT (W6b), the Wob's built-in Squash, the Wob's mono sub split. ESTABLISHED.
- **INV-031**: "Wob step 6: shared distortion kinds, in-module multiband (Squash)... **Blocked**, gate 2026-10-23". The Wob draft decision: multiband **inside** the Wob protects the sub; an insert version later. ESTABLISHED. Contract risk from the gap report: a channel insert after the Wob sees the sub too, and an OTT with big upward gain can pump or raise rumble: the multiband insert needs a **sub-safe low band** (a low band that does not get upward compression below about 60 to 90 Hz, or a "keep lows" bypass). NOT_ESTABLISHED: whether the user wants that in this plugin.
- T23: Stitch's multiband drawing maps to Squash/OTT; face from the PF track. TINTS already has `squash`. ESTABLISHED.
- `docs/design/plugins/reference/multiband.png`: Stitch "MBC-4": four bands, crossovers at 140 Hz, 1.2 kHz, 6.5 kHz; per band: S/M/ON, threshold, ratio, attack, release, knee, makeup, GR meter, band width; master: width, parallel mix, lin-phase 24 dB, M/S, auto makeup, SC listen, input/output stage, oversampling 1x/2x/4x. Inspiration only. ESTABLISHED.
- `crossover.dsp` (DK2 C) already shipped: 3-band LR4 with allpass compensation so the three bands sum flat; outputs `out`, `out2`, `out3`. ESTABLISHED.
- Existing `comp.dsp` is single-band (0.54% phone). ESTABLISHED.

### 5.2 Feature list

| MVP | v2 |
|---|---|
| 3 bands (low/mid/high), LR4 splits (24 dB/oct), min-phase, allpass-compensated so bands sum flat | 4 bands (one more split; allpass count grows as O(N^2), see 5.4); 6 to 48 dB/oct selectable |
| Per band: downward compression (threshold, ratio, knee, attack, release) plus **upward** compression (up threshold, up ratio, gain cap) | Per-band expansion/gate (`range`) |
| Per band: `gain` (makeup), `solo`, `bypass` (per band, plus a per-band "up on/off" and "down on/off") | Per-band external sidechain |
| OTT macros: `depth`, `time`, `upward`, `downward` scale all bands (the xfer_ott shape); in/out gain | |
| Stereo-linked detector per band (mean square of both channels, as `xfer_ott` does) | M/S mode |
| Per-band GR meters read by the face; one combined `reduction` for the patch bay | Per-band cable sources (schema) |
| Crossover frequencies: smoothed, click-free changes | Linear-phase mode (needs native TS FIR/FFT; see 5.4) |
| Lookahead 0 (none) in MVP; mix (parallel) | Lookahead per band |

### 5.3 Parameters (proposal; names permanent)

Bands are numbered 1 to 3 (low, mid, high) so a fourth band can be appended without renaming.

| Name | Range | Unit | Default | Note |
|---|---|---|---|---|
| `xover1` | 40 to 1000 | Hz, log | 120 | same range idea as `low_freq` in `crossover.dsp` |
| `xover2` | 1000 to 12000 | Hz, log | 2500 | as `high_freq` |
| `depth` | 0 to 1 | | 1 | OTT-style macro: scales both branches |
| `time` | 0.1 to 10 | x | 1 | scales all releases |
| `upward` | 0 to 2 | x | 1 | |
| `downward` | 0 to 2 | x | 1 | |
| `in_gain`, `out_gain` | -24 to 24 | dB | 0 | |
| `b1_thr`, `b2_thr`, `b3_thr` | -60 to 0 | dB | -18, -18, -18 | down threshold |
| `b1_ratio` .. `b3_ratio` | 1 to 20 | | 3 | |
| `b1_up_thr` .. `b3_up_thr` | -80 to -10 | dB | -45, -45, -45 | upward threshold |
| `b1_up_ratio` .. | 1 to 8 | | 2 | |
| `b1_attack` .. | 0.1 to 100 | ms, log | 6 | |
| `b1_release` .. | 10 to 2000 | ms, log | 120, 100, 80 | |
| `b1_gain` .. `b3_gain` | -12 to 12 | dB | 0 | |
| `b1_solo` .. | 0/1 | | 0 | |
| `b1_bypass` .. | 0/1 | | 0 | |
| `knee` | 0 to 24 | dB | 6 | shared in MVP |
| `link` | 0 to 1 | | 1 | stereo link |
| `mix` | 0 to 1 | | 1 | parallel mix (the dry is delayed 0 in the MVP since there is no lookahead) |
| `mode` | 0 or 1 | | 0 | 0 = full controls; 1 = OTT macros drive all band thresholds (a mapping, no new DSP; the face switches the plate) |

This is about 38 params: heavy, but a face with three band strips handles it. An alternative: ship the OTT macro version only (about 12 params) as `squash` and the Pro version later. Open question 2.

### 5.4 DSP design

- **Crossover.** Reuse `crossover.dsp` (RBJ biquads, fourth order = two cascaded Butterworth second-order sections). LR4 low and high sum to an allpass (flat magnitude, phase rotating); for three bands the low band additionally passes the high split's allpass so all three sum flat (already written and shipped: ESTABLISHED in the file header). For four bands the allpass-compensation count grows as O(N^2) (source: dsprelated and Audio Weaver crossover notes via search, DIRECTIONAL): the lowest band needs allpasses for splits 2 and 3, the second needs one. Test with the sum-flat bar below.
- **Per band gain computer.** Our own, from `procomp`: dB-domain detector, soft knee quadratic, attack/release as dB-domain 63.2% constants. Add the upward branch: below the up threshold, gain rises by `(1 - 1/up_ratio) * (up_thr - level)` capped at `cap` dB (the `xfer_ott` model caps at about 36 dB and floors total band gain at about -26 dB; those fitted numbers show what a "OTT-feel" needs but must be re-fitted by listening, not copied as ours).
- **`xfer_ott` as a reference.** It is MIT and Faust. It is a model **fitted to measurements of Xfer's binary**; copying its fitted constants into a shipped product is legally permitted by MIT (the author's licence) but ethically/product-wise it is a reverse-fitted clone of a third party plugin, and its author notes "Not affiliated with or endorsed by Xfer Records". Decision for the user (open question 3): **recommended**: write our own structure (3 LR4 bands, up/down per band as above) with our own constants chosen by ear and by our audition metrics, use `xfer_ott` only to understand the structure (per-band mean-square envelope, softplus knee, floors, caps, `time` as release scale, a small DC/Nyquist dither to avoid subnormals). If the user wants the MIT code as a starting point, the licence record must carry "MIT, David Braun, Faust libraries" and we must replace `log`/`exp` per sample (it calls `ma.expm1`, `log`, `exp` per sample, which become JS imports and break the import allow-list; use `dyn_ln`/`dyn_expm`).
- **Per-sample cost control.** Per band per sample: detector (one-pole), dB conversion (`dyn_ln`), gain computer, `dyn_expm`. Three bands, stereo-linked detector: 3 ln plus 3 expm per sample. Procomp does 2 ln plus 2 expm per sample at 1.94%. So 3 bands is about 3 to 4% for dynamics plus crossover (3 splits stereo) plus makeup: **5 to 9%** total (DIRECTIONAL). That exceeds the 2.5% budget noted in LABS §102 ("CPU admission remains blocked by the 2.5% budget"; the user then chose to accept Drive HQ at 6.4%). Mitigation options: compute gain at half rate (every 2nd or 4th sample, linear interpolate) since gain curves are smooth: this can cut detector costs by 2x to 4x with no audible change, but must be tested for aliasing of fast attacks (attack 0.1 ms is sub-block at 4x decimation: limit to 2x or compute attack at full rate). Open question 4: what is the CPU budget for this module?
- **Soft knee and upward gain are the dangerous parts.** Upward compression of near-silence amplifies noise and DC: a floor on the **detector input** (a noise gate or a minimum level, `dyn_ln` clamps at -12 dB below threshold; set the up-branch active only above a floor of about -70 dBFS) prevents the pump-on-silence and keeps a decaying tail finite. Test with a long silence tail.
- **Output hazard.** `xfer_ott`'s own notes warn that the output "can peak well above the input... follow it with a limiter". Our MVP should include a soft ceiling at the output (a fast, transparent clip or a link to the master limiter). ESTABLISHED as a warning in the source comments; the choice is ours.
- **Latency.** MVP has none beyond zero (LR4 IIR is zero-latency, with group delay frequency dependent). Report latency 0. If lookahead is added, copy procomp's fixed-latency contract.
- **Linear phase** (FabFilter offers it; Stitch mock shows "Lin-Phase 24 dB"): needs a FIR/FFT crossover and a latency of about half the filter length (for 24 dB/oct at 100 Hz that is tens of ms); its pre-ringing on low bands is audible on bass and kick. It requires a native TS unit (like our sampler and wavetable). **Not MVP.** The honest recommendation is min-phase LR4 for a dance-music pumping tool; linear phase does not help the OTT sound and costs latency and pre-ringing.
- **Band solo**: mutes the other bands before summing (a solo audition changes the sum; the face must label it audition). **Band bypass**: band passes unprocessed (no gain either) through the same allpass network so the sum stays flat.
- **Control smoothing**: crossover frequency changes recompute biquad coefficients per block; coefficient jumps in biquads cause clicks and, at high Q, transients. Smooth the frequency parameter with a 20 to 50 ms glide at control rate (we already have `glide`); fast sweeps through recomputed coefficients are acceptable for LR4 at Butterworth Q (stable for any frequency). Test the bound.

### 5.5 Ports

`in` stereo, `out` stereo, optionally `key` (v2). Meters: `reduction` (combined, hidden bargraph: the largest of the three band reductions), `gr_low`, `gr_mid`, `gr_high` (hidden, face only), `input_level`, `output_level`. Add `promb` to `COMP_TYPES`. Band outputs as ports (like `crossover.dsp`'s `out2/out3`) are **not** proposed: this is a processor, not a splitter; use the `crossover` module for parallel band processing.

### 5.6 References

| Source | Licence | Use |
|---|---|---|
| Our `crossover.dsp` | ours | The LR4 split, to be lifted into `xover.lib` |
| Our `procomp.dsp` | ours | Gain computer, detector |
| Faust `compressors.lib` `xfer_ott` (David Braun) | **MIT** | Structure reference; fitted constants not copied by default (see above) |
| Faust `filters.lib` `crossover2LR4/3LR4/4LR4/8LR4` | STK-4.3 | Reference for the allpass network; we have our own |
| Faust `compressors.lib` `FFcompressor_N_chan`, `peak_compression_gain_*` | **GPL-3.0-only** | **Do not use** |
| Faust `compressors.lib` `compressor_mono/stereo`, `limiter_1176_R4` | STK-4.3 | Allowed; not needed |
| Giannoulis, Massberg, Reiss JAES 2012 | paper | Log-domain detector after the gain computer; soft knee; branching smooth peak detector |
| Linkwitz Lab "crossovers" page; AES paper (e-lib 11713) via search | pages/papers | LR4 allpass behaviour and 3-way compensation |
| Calf Multiband Compressor | LGPL-2.1-only | Ideas only |
| LSP Multiband Compressor / Expander / Gate | LGPL-3.0-or-later | Ideas only (features: up to 8 bands, solo/mute per band, SC) |
| x42 plugins, ZynAddSubFX, Surge XT, Vital | GPL / GPL3 | Ideas only; Vital in particular has an OTT-like multiband in its effects (DIRECTIONAL; the fetched page did not list effects) |
| Xfer OTT (freeware, closed) | closed | UX/feature bar; "Squash" naming is ours |
| FabFilter Pro-MB | closed | Feature bar: up to six bands, 6 to 48 dB/oct, dynamic/linear/min phase, up/down compress/expand, per-band solo/mute, ext SC, lookahead to 20 ms (as marketed) |

### 5.7 Quality bar and tests

1. **Band sum flat**: with every band neutral (ratio 1, gains 0, up ratio 1), an impulse or a swept sine through the module has magnitude within **0.1 dB** of the input from 20 Hz to 20 kHz (the bar the task sets; `crossover.dsp` claims exact magnitude flatness). Verify for 3 bands at several crossover settings, including the closest allowed (`xover1` near its top, `xover2` near its bottom).
2. **Null with processing off**: all bands bypassed or all ratios 1 and `up_ratio` 1: output minus (allpass-compensated input) is below about -80 dB; the test builds the allpass reference from the same filter structure, or compares magnitude only. Phase rotation is expected (all-pass), so the null is a magnitude test, not a sample test; say so.
3. **Solo/bypass**: solo of one band equals that band's crossover output alone (within float error) with its gain 0.
4. **Static curves**: single-band tones (a sine in the band's centre) show the specified down curve (above threshold: slope `1/ratio`) and up curve (below up threshold, capped), within 0.2 dB, using fixtures for arithmetic and descriptors for structure (no pinned CPU or golden level).
5. **Crossover sweep without clicks**: sweeping `xover1`/`xover2` over 2 s on a noise or tone input: the maximum adjacent-sample delta stays within a bound relative to the input's own delta.
6. **Silence safety**: 60 s of loud programme followed by 60 s silence: finite output, no subnormals, **no gain pumping on silence** (the up branch's floor), terminal meters zero. This is the OTT-style risk.
7. **Stereo link**: linked mode keeps the stereo image (the L/R level ratio of a panned source stays within 0.5 dB through processing, where unlinked would shift it).
8. **Latency probe** equals descriptor (0).
9. **Allocation and imports**: no audio-rate JS math; `count-imports.ts promb`.
10. **Sample-rate independence**: attack and release in seconds, not in samples (the xfer_ott note about OTT counting samples shows the trap): render at 44.1 and 48 kHz and compare the gain envelope within a tolerance.

### 5.8 Auditions

1. Psy bass rolling 16ths: neutral (null), OTT macro at 50% and 100%, and the same with band solos (a sound sheet for the user).
2. Full loop (kick, bass, lead, hats) with depth 0.3: glue.
3. Pad with a long tail into silence: pump-on-silence check (a before/after).
4. Wob/growl bass resample chain: distortion into the multiband: the "Squash" use case (INV-031's reason).
5. Drum bus with slow release and high up ratio: loudness measured by BS.1770 against bypass (soloed, measured, as in audition-renders memory).

### 5.9 Face sketch

Custom face in `packages/plugin-ui/src/promb/`: the Stitch layout is a good fit: a spectrum with **draggable crossover handles** (two lines in MVP), the three bands as strips below the spectrum, each with a live **GR column** meter (reads `gr_*`), and per-strip S/M/ON latches (`kit` latches). A macro row on top (depth, time, upward, downward). Per band threshold lines drawn on the spectrum are a v2. **Not in the face**: "Lin-Phase", "Oversampling" (not real), "SC listen" (not in MVP): the mock shows features we do not have, and T23's rule forbids showing them. Use the `squash` tint (`#55574F`).

### 5.10 Presets

"OTT 100" (depth 1, upward 1, downward 1), "OTT soft" (depth 0.4), "Glue bus" (down only, low ratio, 80 to 200 ms), "Kick punch" (low band, slow attack, fast release, up off), "Bass tame" (low band down, mid up), "Air lift" (high band up only), "Wob squash" (high ratio on mid, release 40), "Parallel crush" (mix 0.4, depth 1), "Pad swell" (up only, long release, `gain` +2).

### 5.11 CPU

3 bands: **5 to 9% phone-core** (DIRECTIONAL), over the 2.5% budget. Decimated gain (2x) could reach 3.5 to 6%. 4 bands adds 1.5 to 2.5%. The user already accepted a 6% effect (Drive HQ), so a decision is needed (open question 4).

### 5.12 Open questions

1. Name and scope: Pro Multiband (38 params) or Squash (OTT macros only)? Both can be one module with `mode`.
2. Sub-safe low band: required (protect the Wob and kick weight)? Default `b1_up_ratio = 1`?
3. May we start from the MIT `xfer_ott` structure and constants? (Recommend: structure yes, constants no.)
4. CPU budget for this module (5 to 9% estimated)? Is 2x-decimated gain computation acceptable?
5. 3 bands or 4 from day one? (Recommend 3; the parameter naming leaves room for `b4_*`.)
6. Oversampling or output ceiling: soft ceiling in module, or rely on the master limiter?

---

## 6. Auto-Pan (`autopan`)

### 6.1 What we already decided

Nothing about a dedicated auto-pan. Relevant existing facts, all ESTABLISHED from the code:

- **Utility** (DK2 C) has `pan` (-1 to 1, a **balance**: the louder side stays at unity, the other side is attenuated: `balL = 1 - pan` for pan > 0), `width` (mid/side), `gain`, polarity; pan is glided; every param is a cable target. A balance of a mono source in stereo only attenuates one side; it is not a constant-power pan.
- **LFO modulator** in the patch bay (`modulators.ts`): updated **once per engine block** (128 frames at 48 kHz, about 2.7 ms, 375 Hz), with shapes, sync (existing `sync` enum with W-a asking for 1/32 and 1/1), retrigger. Its value reaches a target through the converter each block, so a pan driven by the LFO is a stair-stepped signal at 375 Hz, smoothed by whatever glide the target has (Utility's 10 ms glide). That is fine for LFOs up to about 4 to 6 Hz (sine/triangle), but a **square pan** or a fast (a 1/16 at 145 BPM = 9.7 Hz) pan is smeared by the 10 ms glide and has audible stepping if the glide is shorter.
- **Strip pan** exists (`strip.pan`: a cable target `{kind: "strip", param: "pan"}`) and is also block-rate.
- `strip` `sendLevel`, `volDb` are the other strip targets; none is audio-rate.
- Psy FX has sequencer lanes (FX2) and a tempo path for the note pattern: unrelated to the pan.
- **Not decided**: whether the project wants a module for this at all. The user says auto-pan is "not a plugin we discussed".

### 6.2 Honest answer: module or Sound/preset?

| Question | Sound on Utility + LFO (no new DSP) | Dedicated `autopan` module |
|---|---|---|
| Works today | Yes: a connection LFO to Utility `pan` (a preset-like recipe, like the planned "Talk" recipe in P3.4c) | After the build |
| Resolution | Block-rate (about 2.7 ms), so slow rates are fine; square/steep shapes and rates above about 5 Hz are smeared or steppy | Sample-accurate shapes |
| Phase lock to the bar | The LFO modulator has `retrig`, and the song provides `beat` and `section` sources; so locking is possible per LFO, but it depends on the modulator's sync semantics (not verified here: NOT_ESTABLISHED) | Needs the `beat` write (2.4) or free-running |
| Pan law | Utility is balance, not constant-power; mono-ish source gets a level dip/boost behaviour | Choose per mode (balance, constant-power pan, stereo rotation) |
| Width/M-S motion | Can modulate Utility `width` with another cable | Built in |
| Shapes beyond the LFO's | The `shape` painted source (drawn per-bar curve) can drive pan, but block-rate | A drawn shape would be audio-rate with interpolation |
| Cost | Zero DSP; one cable and a modulator | About 0.3 to 0.8% phone-core |

**Verdict.** For **slow** sine/triangle panning, a Sound recipe (LFO plus Utility, or LFO plus strip pan) covers 70% of use and costs nothing: ship it as a **preset/recipe first** (no lane needed; it can be created in an hour by anyone with the Sounds/recipe tooling). A dedicated module is justified only for (1) sample-accurate hard shapes (square, saw, S&H) and fast 1/16 to 1/32 pans, which are common in psytrance and glitch, (2) bar-locked phase, (3) a proper constant-power pan law and M/S width motion in one place, and (4) smoothing control (soft-edge square). It is a small module, so building it is reasonable, but it is the **lowest-value of the four** and is the best candidate to cut if capacity is tight. Open question 1.

### 6.3 Feature list

| MVP | v2 |
|---|---|
| Rate: free Hz or tempo sync (existing 0 to 10, plus 1/32 and bar-based values appended) | 16-step drawn shape or the painted shape's curve |
| Shapes: sine, triangle, saw up, saw down, square, random S&H | Wave "morph" blend |
| `depth`, `width` (extent of travel), `phase` offset (0 to 1), `smooth` (slew of the shape, matters for square and S&H) | Per-band pan (low band stays centre: needs `xover.lib`; a clean "sub stays mono" mode) |
| **Mode**: balance (like Utility), constant-power pan (sin/cos) for mono-ish sources, stereo rotate, M/S width modulation | Audio-triggered (envelope follower or a key) |
| Bar-locked phase (needs `beat`), with free fallback | Link to the `reduction` of the gate |
| Output: `mix`, exact dry at `depth = 0` | |
| Haas-free: no delay is used by any mode (so no comb in mono) | |

### 6.4 Parameters (proposal)

| Name | Range | Unit | Default | Note |
|---|---|---|---|---|
| `bpm` | 20 to 400 | BPM | 145 | hidden, host-written |
| `beat` | 0 to 1e6 | beats | 0 | hidden, host-written (2.4) |
| `rate` | 0.02 to 20 | Hz, log | 1 | free rate |
| `sync` | 0 to 14 | enum | 5 | 0 = free; 1 to 10 as the shared table (1 1/4 ... 10 1/16 triplet); **11 = 1/32, 12 = 1/1 (4 beats), 13 = 2 bars, 14 = 4 bars** (appended, never reordered) |
| `shape` | 0 to 5 | enum | 0 | 0 sine, 1 triangle, 2 saw up, 3 saw down, 4 square, 5 random S&H |
| `depth` | 0 to 1 | | 0.7 | |
| `width` | 0 to 1 | | 1 | extent of travel (1 = full L to R) |
| `phase` | 0 to 1 | cycles | 0 | |
| `smooth` | 0 to 1 | | 0.1 | slew of the shape (square edges, S&H) |
| `mode` | 0 to 3 | enum | 1 | 0 balance, 1 constant-power pan, 2 stereo rotate, 3 M/S width |
| `mix` | 0 to 1 | | 1 | |
| `level` | -12 to 12 | dB | 0 | |

All unit ranges and sync additions follow modfx's enum (do not renumber 0 to 10).

### 6.5 DSP design

- **LFO**: phase accumulator; with sync, `phase = frac(beat_at_write/cycleBeats + elapsed*bpm/60/SR/cycleBeats + phase)`. Sine uses `mfx_sine` (our parabolic approximation, no JS import); triangle, saw, square from the `mfx_lfo`. The existing helpers are `mfx_` prefixed in `modfx.lib`: import it and extend `mfx_lfo` with S&H and the extra shapes **only by appending** (modfx is shared with Phaser, Flanger, Chorus: any edit must keep their golden identical; the coordinator should own a modfx edit or the lane writes its own `ap_` helpers).
- **Smoothing**: a 1-pole on the shape output with a time constant from `smooth` (0 to 40 ms). Square with `smooth = 0` is a hard switch of pan: that is an intentional click-style effect; the default `0.1` gives a short ramp. Test the bound.
- **Pan laws**, `p` in [-1, 1]:
  - *Balance*: `gL = min(1, 1 - p)`, `gR = min(1, 1 + p)`, as Utility. Centre is unity, no compensation. Suitable for stereo sources.
  - *Constant power*: `theta = (p + 1) * pi/4`, `gL = cos(theta)`, `gR = sin(theta)` applied to the mono sum (L+R)/2 for a mono-ish source or to each channel for a stereo source ("dual pan": L pans from its position, R likewise). Centre is -3 dB (the standard law; SOS and Steinberg docs list -3, -4.5 and -6 dB variants: DIRECTIONAL from search summaries). A `makeup` of +3 dB at centre is wrong for the dry path; keep the law pure and let `level` compensate.
  - *Stereo rotate* (a true "stereo pan"): a 2x2 rotation of the (L, R) vector, `L' = cos(a) L - sin(a) R`, `R' = sin(a) L + cos(a) R`, which preserves power and the width of a stereo source (a Haas-free, delay-free way to move a stereo image, but mid/side swaps at large angles: limit `a` to +-45 degrees).
  - *M/S width*: encode `M = (L+R)/2`, `S = (L-R)/2`; modulate `S` gain by `1 + depth*lfo`; decode. Equivalent to the Utility `width` under an LFO.
  - Use `sin`/`cos` from a cheap polynomial in WASM (a parabolic `mfx_sine` is accurate to a few percent; for pan laws that error is audible as a level wobble: use a better approximation, error under 0.01 dB. The `mfx_sine` correction `0.225*(b*|b|-b)+b` has a peak error of about 0.1%, about 0.01 dB: probably fine; verify). No `sinf`/`cosf` JS imports at audio rate (allow-list).
- **No latency, no delay line**: Haas-free by design.
- **Click-free**: all parameter changes are glided (10 ms); mode switches crossfade by computing all four laws and cross-weighting (cheap, 4 muls).
- **Mono compatibility**: constant-power pan summed to mono has a level swing; balance on a stereo source does not; rotation sums to mono with comb-free level changes; M/S width mono-sums to constant. Include this in the face's mode explanation (a short caption).

### 6.6 Ports

`in` stereo, `out` stereo. A hidden `pan_out` bargraph (the current pan, -1..1) is cheap and gives the face a live dot and gives a patch-bay **source** (the pan position could drive a filter) if the coordinator widens the `meter` ref list. Optional, v2 at the schema level.

### 6.7 References

| Source | Licence | Use |
|---|---|---|
| Our `modfx.lib`, `utility.dsp`, `space3d.dsp` | ours | LFO, sync, pan, width, glide |
| Sound on Sound "what pan law setting should I use", film-mixing.com, Steinberg WaveLab pan-law docs (via search) | text | Pan law definitions (-3, -4.5, -6 dB) |
| Faust `misceffects.lib` `uniformPanToStereo` (STK-4.3), `stereo_width` (STK-4.3), `ms_enc`/`ms_dec` (MIT) | permissive | Optional helpers; trivial to write ourselves |
| Faust `analyzers`/`spats` `panner` etc. | see spats.lib: MIT per function, e.g. `spcap` | Not needed |
| Calf Auto-Pan: not listed in Calf's README (the fetched doc lists a Haas Stereo Enhancer and others but no auto-pan; DIRECTIONAL: it may exist under another name) | LGPL-2.1 | Ideas only |
| LSP Panorama | LGPL-3.0-or-later | Ideas only |
| Soundtoys PanMan | closed | Feature bar: LFO and random modes, step mode, shape mode, trigger divider, analog saturation modes, width/speed/offset, threshold-triggered |
| Cableguys PanShaper | closed | Feature bar: drawn waveform, beat-sync, MIDI/audio trigger, envelope followers, multiband panning, balance/stereo-combined modes, Haas panning (0 to 40 ms), vectorscope, smoothing |
| Xfer/Cableguys ShaperBox | closed | Ideas (multi-effect shaper) |
| Airwindows `Pan` and similar | MIT | Allowed; trivial; not needed |

### 6.8 Quality bar and tests

1. **Exact dry** at `depth = 0` and at `mix = 0` (bit-for-bit), for every mode (balance and rotate at centre are bit-exact only if the laws compute exactly 1.0 and 0.0 at centre: verify; constant-power at centre is -3 dB by law, so `depth = 0` must bypass the law, not apply it).
2. **Constant power** (mode 1): for a mono-in-stereo noise source, `L^2 + R^2` over a full cycle stays within 0.1 dB of its mean when `smooth` is small; rotation preserves `L^2 + R^2` exactly within float error.
3. **Phase lock to the bar** (if `beat` exists): with `sync = 1/4`, the pan reaches its extremum at the sample where `beat` is an integer, within 1 sample, after a simulated seek to a random beat (coordinator-written events).
4. **Rate accuracy**: for sync values and tempos, the measured pan period equals `beats*60/bpm*SR` within 0.1%.
5. **Click bound**: square at `smooth = 0.1` and at mode switches: adjacent-sample delta bounded; at `smooth = 0` the edge is an intentional step (assert the step is monotone and single).
6. **Mono compat**: the mono sum of mode 3 (M/S width) equals the input's mono sum bit-exactly (mid is untouched) within float error; the other modes' mono-sum swing is reported, not hidden.
7. **Latency 0**, no allocations, no JS math at audio rate, 60 s extremes finite.
8. Smoothing: S&H samples change only at its steps.

### 6.9 Auditions

1. Stereo pad: sine 1/2 and 1 bar at depth 0.7, three modes in sequence.
2. Psy lead 1/16 square pan (hard) with `smooth` 0 versus 0.2.
3. Mono hi-hat: constant-power versus balance (to hear the level behaviour).
4. Bar-locked pan on a kick-and-bass loop: the pan hits left on the downbeat each bar.
5. Mono-sum render of each mode.

### 6.10 Face sketch

Small custom face or AutoFace plus one graphic: a **horizontal pan strip** (a dot moving left-right in real time, from `pan_out`) over the LFO waveform preview (the shape with `phase`, `smooth` and `depth` drawn the way the sweep glass draws the DSP's curve: LABS §89 says the glass must draw the DSP's curve, so use the same equation from `src/*.mjs` shared tables). Shape selector as segments; mode as a segment with a one-line caption; sync as the existing sync selector. AutoFace may suffice for a first lane: the manifest lists AutoFace as the default for effects with a layout, so a custom face is optional and the lane deliverable "custom face" becomes the small strip above.

### 6.11 Presets

"Slow drift" (sine, 2 bars), "Hard 1/8" (square, smooth 0.05), "Trance sweep" (triangle 1/4, depth 1), "Tape swirl" (sine 0.4 Hz, depth 0.5), "Random spray" (S&H 1/16), "Rotate stereo" (mode 2, 1 bar), "Width pulse" (mode 3, 1/8), "Mono-safe" (mode 3, depth 0.5), "Ping-pong gate" (square 1/8 with the gate keyed).

### 6.12 CPU

0.3 to 0.8% phone-core (DIRECTIONAL): a phase accumulator, one parabolic sine, a handful of multiplies and smoothers. Modfx effects measured 0.17 to 0.6 (Flanger, Chorus).

### 6.13 Open questions

1. Module or recipe (Sound) only? (Verdict above: recipe first, module if the user wants fast/hard pans and bar-lock.)
2. Accept the `beat` host write (2.4)? Without it, bar lock does not exist.
3. Which pan laws are wanted in the MVP? (I recommend balance, constant-power, rotate; M/S width in the same module.)
4. A per-band pan with sub stay-mono (needs `xover.lib`; v2)?
5. Is a shape editor (draw your own curve) wanted at launch? (It overlaps ShaperBox/PanShaper; the painted-shape source already exists; I recommend v2.)

---

## 7. Licence table (every source cited)

| Source | Licence | Verified how | Allowed use here |
|---|---|---|---|
| Faust `compressors.lib` `ratio2strength`, `peak_*`, `FF/FB/RMS_*compressor*`, `*_expansion*`, `expander*`, `limiter_lad_*` | GPL-3.0-only (per-function `declare`) | Raw file, 2026-10-12 | **Never** in shipped code |
| Faust `compressors.lib` `compressor_mono/stereo/lad_mono`, `compression_gain_mono`, `limiter_1176_R4_*` | STK-4.3 | Raw file | OK (not needed) |
| Faust `compressors.lib` `xfer_ott` (David Braun) | MIT | Raw file | OK to use or port with attribution; see 5.4 on the product question |
| Faust `misceffects.lib` `gate_mono`, `gate_gain_mono`, `gate_stereo`, `stereo_width`, `uniformPanToStereo`, `reverseEchoN` | STK-4.3 | Raw file | OK |
| Faust `misceffects.lib` `xferDimensionExpander` | MIT | Raw file | OK |
| Faust `misceffects.lib` `echo` (Romain Michon) | LGPL-2.1+ with the Faust exception | Fetch summary | OK in compiled output (our scanner ranks it as FAUST_LGPL) |
| Faust `filters.lib` `crossover2LR4/3LR4/4LR4/8LR4`, `allpassnn`, `lowpass` | STK-4.3 | Raw file | OK |
| Faust `delays.lib` (`fdelay*`, by J. O. Smith; declared per function) | STK-4.3 / LGPL+exception | Raw file header lists; per-function lines not all read | OK, confirm by the build's licence scanner |
| Faust `basics.lib` (`ba.tau2pole` STK-4.3; `ba.db2linear` LGPL+exception) | as shown | Our own descriptor `licenceDetail` (ESTABLISHED) | OK |
| Faust `spats.lib` `spcap`, `binauralModel` | MIT | Raw file | OK (not needed) |
| Airwindows | MIT | Repo page (copyright holder not shown) | OK to read/port |
| Signalsmith Audio DSP library | MIT | Repo page | OK (C++ header-only; reference only, we write Faust/TS) |
| ChowDSP `chowdsp_utils` | Mixed: DSP modules GPLv3; some common utilities BSD | Repo page | DSP modules **no**; check each module |
| LSP Plugins | LGPL-3.0-or-later (and GPL-3.0 for some parts) | Search and repo page | Ideas only |
| Calf Studio Gear | LGPL-2.1-only | Repo page | Ideas only |
| x42 plugins | GPL (v2 or v3 by plugin) | Not opened (page 404); knowledge | Ideas only (DIRECTIONAL) |
| Surge XT | GPL-3.0 | Repo page | Ideas only |
| Vital | GPLv3 (source); presets separate | Repo page | Ideas only |
| ZynAddSubFX, Dragonfly Reverb, DISTRHO ports | GPL (Zyn GPL2; Dragonfly GPL3 for most) | Not opened; knowledge | Ideas only (DIRECTIONAL) |
| JUCE | AGPL/commercial (JUCE 8) | Not opened; knowledge | Avoid (including examples) |
| SADIE II HRTF | Apache-2.0 | Search summary; verify against the dataset's licence file | RV3 only, later |
| HUTUBS HRTF | CC BY 4.0 | Search summary | RV3 only; attribution |
| Valhalla (free plugins), Soundtoys, FabFilter, Xfer OTT, Cableguys, Kilohearts | closed | Marketing pages | Feature and UX bar only; no code |
| Papers: Giannoulis/Massberg/Reiss 2012; Laakso et al. 1996; Brown & Duda 1998; Dattorro 1997 | publications | Citations only | Algorithms, not code |

Repo rule recap: shipped code stays permissive; GPL goes only into `packages/*-gpl/` or a separate helper process; every module records its licence; the licence scanner (`scripts/licence.ts`) reports it and a person decides.

---

## 8. Risks and open questions (consolidated)

### 8.1 Risks

1. **CPU budget.** Multiband (5 to 9% phone-core) and a four-tap spatial delay (2.5 to 4%) are above the 2.5% budget mentioned in LABS §102. The coordinator needs a decision, or the plan accepts a measured over-budget status like Drive HQ. All numbers are DIRECTIONAL until measured.
2. **Shared-file conflicts** across four lanes (2.3). Mitigation: the scaffold commit and numbered LABS sections.
3. **A module extraction changing procomp's output** if the coordinator lifts `dyn.lib` out of procomp: mitigate with a compiled golden before extraction (the vowel precedent).
4. **`beat` host write** (2.4) touches the engine's event loop used by every synced module: a mistake there affects delay, phaser, Psy FX, the instruments. Mitigation: a new set `BEAT_SYNCED` for new modules only; no existing module gets the write.
5. **OTT-style pump on silence and DC** (5.4, test 6).
6. **Aliasing in the 3D Delay's loop saturation** (3.5): not covered by Drive's bar.
7. **Face scope creep**: the Stitch mocks show many features that do not exist (transient punch, binaural crossfeed, lin-phase, oversampling, HRTF). T23's rule applies: draw only real controls.
8. **Gate trigger port** needs schema work for more than `reduction` (coordinator-owned).
9. **Parameter name permanence**: names in 3.4, 4.3, 5.3, 6.4 become host-automation IDs once a plugin ships. Numbered families (`tap1_*`, `b1_*`) were chosen so bands/taps can be appended without renames; any rename after shipping needs descriptor versioning.
10. **Sample-rate behaviour**: procomp's 240-frame latency is fixed in frames (5 ms at 48 kHz only): the gate inherits it. Documented as a caveat; not a new risk.
11. **Reverse-fitted constants** (`xfer_ott`) have an ethical/product question (5.4).

### 8.2 Open questions for the user (priority order)

1. Auto-Pan: recipe (Sound) first, or a module? Accept the `beat` write?
2. 3D Delay: headphone-binaural or speaker-safe? Insert or send? Fixed four taps or more? Key-ducking from the kick?
3. Multiband: Pro (about 38 params) or Squash only (about 12)? Sub-safe low band? May we use the MIT `xfer_ott` structure, and its constants?
4. CPU budget for the multiband and delay (over 2.5% accepted?); decimated gain computation acceptable?
5. Gate: is `reduction` enough as a patch-bay source for MVP, or do you want the gate-open edge pulse (P3.4c's transient trigger) now (a schema change)?
6. Names: `delay3d`, `progate`, `promb`, `autopan` (and whether OTT is a preset of `promb` or a separate `squash` module for the Wob).
7. Foundation commit: do you want the coordinator to land `dyn.lib` and `xover.lib` and the scaffold first (recommended)?

---

## 9. Suggested lane plan (for plan mode)

| Step | Owner | Deliverable | Gate |
|---|---|---|---|
| 0 Foundation | Coordinator (or Sol `medium` chore, coordinator-reviewed) | `dyn.lib`, `xover.lib`, scaffold stubs in `facts.ts`, `events.ts`, `compile.ts`, `manifest.ts`, layouts index, reserved LABS §103 to §106, `beat` write if accepted | Typecheck, DSP build of the stubs, procomp/crossover goldens unchanged |
| 1 Wave (parallel) | Sol: `delay3d`; Terra A: `progate`; Sonnet: `promb`; Terra B: `autopan` | Each: DSP, descriptor, layout, face, presets, tests, audition script, LABS section, its own phone-core CPU measurement against Pro EQ 0.1.0 | Focused tests, typecheck, build in the clone; no full suite (coordinator's) |
| 2 Merge | Coordinator | Read each diff; restore other descriptors; whole suite under `flock`; licence audit (sellable profile); Chrome checks | `node ... licence-audit --profile sellable` passes |
| 3 User ear | User | Renders in `~/Downloads/` | User approval |

If capacity is tight, cut order: Auto-Pan (ship as a recipe), then the 3D Delay's elevation and tape features, then multiband's per-band solo UI. Do not cut the foundation commit.

---

## 10. Sources and access dates (all accessed 2026-10-12)

Code and text opened (raw or page):
- https://raw.githubusercontent.com/grame-cncm/faustlibraries/master/compressors.lib (per-function licences; `xfer_ott` text)
- https://raw.githubusercontent.com/grame-cncm/faustlibraries/master/misceffects.lib
- https://raw.githubusercontent.com/grame-cncm/faustlibraries/master/filters.lib (crossover licences)
- https://raw.githubusercontent.com/grame-cncm/faustlibraries/master/delays.lib
- https://raw.githubusercontent.com/grame-cncm/faustlibraries/master/spats.lib
- https://github.com/airwindows/airwindows (MIT)
- https://github.com/Signalsmith-Audio/dsp (MIT)
- https://github.com/Chowdhury-DSP/chowdsp_utils (per-module licences)
- https://github.com/calf-studio-gear/calf (LGPL-2.1-only; plugin list)
- https://github.com/lsp-plugins/lsp-plugins (LGPL-3.0; plugin families)
- https://github.com/mtytel/vital (GPLv3)
- https://github.com/surge-synthesizer/surge (GPL-3.0)
- https://www.fabfilter.com/products/pro-g-gate-expander-plug-in
- https://www.fabfilter.com/products/pro-mb-multiband-compressor-plug-in
- https://www.soundtoys.com/product/echoboy/
- https://www.soundtoys.com/product/panman/
- https://www.cableguys.com/panshaper

Search results consulted (summaries only, DIRECTIONAL):
- Giannoulis, Massberg, Reiss, "Digital Dynamic Range Compressor Design: A Tutorial and Analysis", JAES 60(6), 2012: https://aes2.org/publications/elibrary-page/?id=16354
- Linkwitz-Riley and 3-band compensation: https://linkwitzlab.com/crossovers.htm ; https://www.diyaudio.com/community/threads/dsp-xover-when-would-you-all-pass.415309/ ; https://documentation.dspconcepts.com/awe-designer/8.D.1.2/crossoverfilterfract32 ; AES e-library 11713 (https://aes2.org/publications/elibrary-page/?id=11713)
- Gate hysteresis, hold, lookahead definitions: https://g8-gate.readthedocs.io/en/latest/controls.html ; https://help.apple.com/logicpro-effects/mac/10.2/en.lproj/lgcef1bececd.html
- Pan laws: https://www.soundonsound.com/sound-advice/q-what-pan-law-setting-should-use ; https://film-mixing.com/2015/08/22/understanding-stereo-and-surround-pan-laws-in-pro-tools-and-dolby-atmos/ ; https://archive.steinberg.help/wavelab_pro/v12/en/wavelab/topics/audio_montage/clips_envelopes_pan_laws_c.html
- Fractional delay: Laakso et al. 1996 (IEEE SPM 13(1)); https://dsprelated.com/freebooks/pasp/Delay_Line_Signal_Interpolation.html ; Dattorro 1997: https://ccrma.stanford.edu/%7Edattorro/EffectDesignPart1.pdf
- Head model: Brown & Duda 1998 (abstract via https://auditory.org/asamtgs/asa97pen/2pPP/2pPP15.html search summary)
- HRTF datasets: https://york.ac.uk/sadie-project/database.html ; https://zenodo.org/records/10886409 ; https://depositonce.tu-berlin.de/items/dc2a3076-a291-417e-97f0-7697e332c960/full

Repo files read: `CLAUDE.md`; `packages/synth-dsp/README.md`; `dsp/delay.dsp`, `procomp.dsp`, `crossover.dsp`, `space3d.dsp` (header), `modfx.lib` (header), `utility.dsp`; `scripts/facts.ts` (IMPORT_ALLOW, PORTS, LATENCY_PROBE); `packages/plugin-ui/README.md`, `src/manifest.ts`, `src/layouts/procomp.ts`, `src/layouts/effects.ts`; `packages/synth/src/engine/events.ts`, `compile.ts`, `bay.ts`, `modulators.ts`, `schema/bay.ts`; `LABS.md` §70, §75, §97, §100, §102; `docs/reviews/implementation-plan-2026-10-11.md`; `docs/future/future-upgrades-emergent-insights.md` (E16, T23); `docs/synth/research/wob-growl-research-2026-10-11.md`, `wob-gap-report-2026-10-02.md`, `wavetables-fx-dsp-2026-10-12.md`; `docs/synth/plans/wavetable-psyfx-2026-10-12.md`; `docs/design/plugins/reference/` (gate, multiband, delay images).

Not done: no listening, no measurement, no build, no test run. All CPU figures and all "about N dB/ms" tuning numbers marked DIRECTIONAL are estimates.
