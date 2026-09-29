# Stitch ideas worth taking into Claude's design

Compared 2026-09-29: all 25 Stitch screens against the matching Claude screens (Rack, Playlist, Mixer, Roll, Patch, Mod, Kick/PsyBass, Sing 1-4, Export, Automation) and against `PLAN.md`, `LABS.md` and the phone rules. Default was SKIP: an idea is kept only if it clearly saves a producer time or gives a "wow", and Claude does not already cover it.

## 1. Verdict

- Claude's design stays the base. Stitch is a moodier restyle of the same idea, with 25 screens, no specs, text at 9-10 px, cut-off labels and several features we cannot build.
- Only 11 Stitch ideas earn a place. The best are: a **release report with a low-end mono check**, **MONO/DIM monitor keys**, a **duck curve**, **shape stamps for automation** and a **per-note slide flag for acid lines**.
- Several items on the first HANDOFF list turn out to be already in Claude's design (clip popover, minimap, kick preview + HIT, macro targets); they are dropped below, so HANDOFF's "ideas to take" list should be shortened.

## 2. Adopt / adapt

| Idea | Stitch screen | Where it goes in Claude's design | A/A | Why (what the producer gains; why Claude lacks it) | Effort | Milestone |
|---|---|---|---|---|---|---|
| **Release report card**: integrated LUFS, true peak, inter-sample overs, **low-end mono correlation below 120 Hz**, each Pass/Warn with a one-line reason; plus "Est. size", "also make an MP3", and MIDI + Project options | `export_sheet_master_formats_release_report` | `Export` sheet (add a Report card after rendering; add MIDI and Project to the WHAT/FORMAT keys) | Adapt | Producer knows the master is club-safe and kick + bass are mono-compatible before sharing. Claude's Export only renders. PLAN M7 already builds `releaseReport()`; add the correlation number (computed in JS from the decoded render) and use Pass/Warn **words**, not colour. Loudness targets (-14 / -9 LUFS) appear only as marks on the report, not as a processing mode. Skip 96 kHz, "32-bit float" only if cheap | M | M7 |
| **MONO and DIM keys on the master** (monitor only, never in the export) | `mixer_console_strips_stereo_meters`, `mixer_landscape_console_multi_bus_desk` | `MixerSingleMaster`, `LandMixer` master strip (two 44 px keys under the fader) | Adopt | One tap to check that the psy kick and sub survive in mono, and to drop level for detail work. FL producers expect it; Claude has nothing like it | S | M5 |
| **Duck curve and live gain-reduction readout** on the ducked strip | `mixer_console_strips_stereo_meters` (SIDECHAIN DUCK), `mixer_channel_strip_detail_portrait` (GR meter) | Grow "Ducked by Kick -3 dB" (`MixerSingle`, `LandMixer` inserts panel) into a small curve of the duck shape (depth, release) with the live GR bar | Adapt | Sidechain is the central psytrance mix move; tuning release by eye against the kick beats reading one number. Needs the Ducker to expose a gain-reduction value (a Faust bargraph) | M | M5 (Ducker in M3) |
| **Note name next to Hz on Kick Tune** ("52.4 Hz [G#1]") | `instrument_panel_psy_bass_kick` | `KickPanel`: Tune tape and the number-entry sheet | Adopt | Tuning the kick to the bass root is the first job in a psy low end; Claude shows Hz only | S | M4 |
| **Sub oscillator (-1 / -2 oct, level) on PsyBass** | `instrument_panel_psy_bass_kick`, `psy_bass_standalone_vst3_plugin_window` | `PsyBass` panel, Osc block (one segmented key + a Sub knob). PLAN lists a "sub" for Kick but not PsyBass | Adopt | Weight under a saw/pulse bass without a second instrument. One extra oscillator in the Faust module; the Sol-4 kick/bass fixture should include it | S UI, M DSP | M3 then M4 |
| **Shape stamp for automation** (sine, triangle, saw, pulse, random) with rate and depth, converted to points; plus flip/reverse the clip | `automation_clip_editor_playlist_overlay_b_zier_tools` (LFO MODE, Pulse, flip arrows) | `AutoClip` header, next to Point / Pencil / Line; a "Shape" key opens a small sheet | Adapt | FL's automation-clip LFO: a 1/8 cutoff wobble in two taps instead of dozens of points on a phone. Claude only has hand-drawn points. No engine change (output is ordinary points) | M | R11 |
| **Per-note Slide flag** (legato glide into that note) with the PsyBass glide set to "slide notes only" | `piano_roll_note_grid_velocity_editor` (SLIDE badge), `psy_bass_standalone...` (Acid glide, legato) | `Roll` note inspector (Slide toggle beside Velocity), `PsyBass` Glide (Always / Slide notes) | Adapt | Acid/303 lines are the sound; without a slide flag glide is on for every note. The note schema (`schema/song.ts`) has velocity only, so this is a schema field plus a glide gate in the module | M | M2a schema addendum, M3 module, M6 UI |
| **Pattern tray search and type filter** (All / MIDI / Audio / Auto) with a one-line note per pattern | `playlist_landscape_arranger_pattern_vault` | `Playlist` and `LandPlaylist` "Patterns" drawer (search field + four filter keys; keep Claude's tap-to-stamp) | Adapt | Songs quickly reach dozens of patterns; Claude's tray only scrolls. Not needed until then, so keep it small | S | M6 |
| **Cable-type filter and hide-cables toggle** with counts (All 7 / Audio 3 / Notes 1 / Mod 2) | `patch_bay_modular_node_canvas_cable_matrix` | `Patch` legend row (make the legend chips tappable filters) | Adopt | On a phone-sized canvas the only way to read a busy patch is to show one cable type. Claude's legend is passive | S | M10 |
| **Preset arrows and A/B on the instrument header** | `psy_bass_standalone...`, `aether_x...`, `instrument_panel...` | `PsyBass` / `KickPanel` header: ‹ preset name › (44 px) and A / B keys holding two parameter sets | Adapt | Auditioning presets and comparing an edit is the sound-design loop; Claude needs two taps to reach the browser per preset. A/B is only a second in-memory parameter set (not saved unless kept) | M | M4 |
| **Adaptive snap** (grid follows zoom) | `playlist_landscape_arranger_pattern_vault` | `LandPlaylist` snap key: add "Auto" beside 1/16, 1/8, 1/4 | Adopt | Fingers cannot hit 1/16 at low zoom; Auto makes drags land where you meant. Tap alternative already exists (steppers) | S | M6 |

## 3. Skip / avoid

**Avoid: dishonest or off-identity (do not copy these)**
- "Google Lyria co-producer / stem inference / GENERATE STEM $0.08", "Lyria AI" patch module, "Audio -> Stems" Sing tab, Lyria stem clip in the playlist. Lyria cannot make stems or take audio (LABS §3-8). Nothing should suggest it can, or that a patch trigger spends money.
- "Generate MIDI & Synth stack $0.08" on Sing, "Lyria DSP will transcribe", "Neural timbre model", "A.I. creativity 0.65". Sing is local and free (PLAN M8b); a price chip would break that promise. Claude's only paid step is the optional Polish, hidden until a provider exists.
- The invented legal text ("Biometric audio consent protocol... CC-BY Studio") and "zero cloud retention" claims. Claude's consent sheet says what is sent, to whom and that retention is the provider's. Keep it.
- Fake hardware modelling: "analog summing engine / VCA", "virtual tape noise -84 dB", "headroom +24 dBu", "chassis temperature", "SSL-9000K", "Lexicon 480L", "Pultec", "Ozone", "Virus", "909", "TB-303" as names. We have none of it; brand names invite trouble; PLAN says no artist or hardware brand claims.
- Spectral granular / resonator / chaos-LFO plugin (Aether X). Not in the plan, heavy for a 3.5 GB phone, and off the psytrance path.
- Eurorack look-and-feel inside Patch: V/OCT and CV jacks, drape/sag, snip. Our three cable types (audio, notes, mod) are clearer. Stitch's fat cables also run across module labels and knobs, hiding them.
- Rack channel rows that expand into a tall 16-step column (half empty, cut-off names "SUB-KIC..."). Claude's one-line preview is better.
- Text at 9-10 px, truncated tape labels, chips under 44 px, colour-only lane and cable meaning. Fails the phone rules.
- Navy-and-serif/marker palette drift. Keep our slate tokens and one tape style.
- Landscape mixer with 11 strips at once and "Rotate device for Eurorack view" nag. Strips fall below 44 px; Claude's bank switch is right.

**Skip: already covered or merely nice**
- Clip action popover, arrangement minimap with sections, kick preview scope + Trig, macro "linked mod" chips, insert list, 8 slots, sends, prev/next strip arrows, channel colour codes, Fit to song / Sing freely, headphones hint, privacy line, take cards, Keep voice, Natural-Tight slider, unsure-note hatching, ghost notes, knob menu. Claude has all of them, mostly better (macro ranges, tap alternatives). Check only that a block has an explicit "Edit in roll" action; add one key if not.
- Status footer (48 kHz / 24-bit / buffer / "clock internal"). Real values already belong in `AudioSettings`; the phone has no room; "clock" has no meaning without external sync.
- Automation cursor tooltip with percentage, "18.4 kHz (max)" peak labels, colour per target type, tension numbers. Claude shows time and value already and colours by channel.
- Copy/paste value and "Reset (1.42 kHz)" label in the knob menu. Tiny gain.
- Legato, Humanize, Flam, Arp-stamp buttons on the roll. Psy rolling bass is grid-tight; the arpeggiator belongs to M9.
- Pan / pitch-bend / CC lanes under the roll. Automation clips cover it.
- Sing live Hz readout with "confidence 96 %", "Monitor: ON", "Snap all", metronome/pre-roll cards. Claude's trace, count-in and level meter cover them; "confidence" would overstate what the pitch tracker knows.
- Add-module search and counts. Revisit at M11 when there are 20+ modules.
- Track header showing output bus, record-arm and READ keys. Cramped; there is no automation recording.
- "Studio view" with mixer docked under the playlist and "mobile mirror". Desktop pass, later.
- Analyzer-over-strip, snapshot key, background chime, quick I/O sidebar, 96 kHz.

## 4. Missing features suggested by Stitch (for plan or roadmap)

1. **Monitor-only MONO / DIM** and a mono-compatibility number in the release report (M5, M7). Cheap, and useful for psytrance low end.
2. **Per-note slide (and accent) flag** with a PsyBass slide-only glide. Needs a note-schema field now (M2a addendum), before songs are saved without it.
3. **Automation shape stamps** (R11): LFO-style shapes turned into editable points.
4. **Sing: tap an unsure note to hear its top alternatives** (a second opinion from Basic Pitch, PLAN M8b step 4) and pick one. Stitch only draws the idea; we can make it real and it is a "wow" moment. Needs the transcriber to return candidate pitches.
5. **Seeded "Mutate" on step patterns** (M11 Step Sequencer). Fast idea generation; `rng.ts` already exists and the result must be one undoable command.
6. **Desktop "Studio view" layout** (arranger, docked instrument and mixer tray in one screen), when the desktop pass starts. It matters for the planned move to a desktop and controller.
7. **Not a feature, a caution:** any "loudness target" that changes the audio (limiter to -9 LUFS) is new scope; keep it as report marks until the output-guard limiter is in and you decide.
