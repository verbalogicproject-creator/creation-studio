# Design prompt, add-on: the screens the Lite (phone) version still needs

For Claude design, as a follow-up to the Synth tab design (`verbalogicproject-creator/Design`, branch `claude/synth-tab-mobile-design-dw83mm`). Paste **Part A** first, then ask for the screens in **Part B** one or two at a time.

---

## Part A: brief (paste this first)

This is an **add-on to the existing Synth tab design, not a redesign.** Keep everything that exists: the tokens (`--cs-*`), the "console and scribble strip" identity, every component in `specs/components.md`, and the hard rules (touch targets at least 44 × 44 px, no information by colour alone, text contrast at least 4.5:1, a tap alternative for every drag, no sideways page scroll, reduced motion respected). Reuse the existing components wherever they fit. Add a new component only when nothing existing can do the job, and say so in the notes.

**What changed in the product:** Creation Studio now has two profiles of the same app, with one song format.

| Profile | Device | What it is |
|---|---|---|
| **Lite** | Android phone (Chrome, 412 px portrait; 892 × 412 landscape) | The essentials for making a full track on the phone |
| **Full** | Desktop PC (1440 px) | Everything in Lite, plus the patch canvas, Morph, the full mixer, AI stems, plugins |

A song made in Lite opens in Full unchanged. A heavy song from Full opens in Lite with its heavy tracks **frozen** (played as audio).

**The Lite set** (the phone can play this live; the numbers come from measurements on the device):
- **Drums:** Kick (a synth, already designed), and a **Drum Kit** that plays samples: snare, closed hat, open hat, cymbals, plus free pads.
- **Bass:** Psy Bass (already designed).
- **Synths:** one small **Lite Synth**, used on one or two tracks: 2 oscillators, a filter, an AHDSR envelope (attack, hold, decay, sustain, release), one LFO, 6 voices.
- **Lyria:** AI takes as audio tracks (the Generate screen is already designed).
- **Per track:** volume, pan, mute, solo, a 3-band EQ, a reverb send, a delay send, and ducking from the kick.
- **Shared:** one reverb, one delay, a limiter on the master.
- **Editing and playing:** piano roll, playlist, on-screen keys (all already designed), and a **drum step grid**.
- **Safety:** a CPU meter, voice limits, and **Freeze** for a track when the phone runs out of power (the Overload screen is already designed).

**Design phone portrait first.** Show landscape only where a screen needs the width (the drum grid). Desktop versions are not needed in this round.

---

## Part B: screens (ask for these one or two at a time)

1. **Drum Kit panel** (portrait, an instrument panel like Psy Bass):
   - 8 pads in a 4 × 2 grid. Each pad shows its name on a tape (Snare, Closed hat, Open hat, Crash, Ride, Clap, two free) and its channel colour. Tapping a pad plays it and selects it.
   - For the selected pad: the sample's waveform with start and end handles, and knobs for Tune, Decay, Filter (cutoff) and Level, plus Pan. A "Choke group" switch, so the closed hat cuts the open hat.
   - A "Change sample" key that opens the sample picker (screen 3).
   - States: empty pad, pad playing (lamp), pad muted, sample missing.

2. **Drum step grid** (portrait and landscape):
   - One row per pad of the kit, plus a row for the Kick, 16 steps per bar, with bars paged (1–4).
   - A step has three levels: off, on, accent. Tap cycles through them. Holding a step opens its velocity (and later its per-step settings).
   - Per row: the name tape, mute, and a "fill" menu (every 2nd, every 4th, off-beats, clear).
   - Swing for the grid, and the pattern length (1, 2 or 4 bars).
   - Uses the existing step cell. Show the playhead column while playing.

3. **Sample picker** (a bottom sheet):
   - Three sources as tabs: **Kit** (the built-in free samples), **My library** (the user's sounds, including cut-up Lyria takes), **Freesound** (search; shows the licence and the author of each result).
   - A row per sample: play, name, length, a small waveform, the licence chip (CC0, CC-BY).
   - A search field and a filter by type (kick, snare, hat, cymbal, percussion, effect).
   - States: loading, no results, no connection.

4. **Lite Synth panel** (portrait, an instrument panel like Psy Bass):
   - Plates: **Osc** (2 oscillators: wave, octave, detune, mix), **Filter** (type low/high/band, cutoff, resonance, envelope amount), **Amp envelope** (the existing AHDSR editor), **LFO** (shape, rate synced to the tempo or free, amount, and a target chosen from Cutoff, Pitch, Volume), **Output** (glide, level).
   - The voice count shown small ("6 voices"). The preset chip opens the existing preset sheet.
   - It must fit one phone screen height with scrolling only inside the panel.

5. **Track FX sheet** (a bottom sheet opened from a Rack row or a mixer strip):
   - **3-band EQ:** Low, Mid, High gain, with the existing EQ curve drawn small behind them.
   - **Sends:** Reverb and Delay as two knobs.
   - **Duck:** on/off and amount, with the existing duck indicator ("ducked by Kick −3 dB").
   - One line that says the full mixer, with insert slots and groups, is in the Full version.

6. **Frozen track states** (no new screen; show the states on existing parts):
   - A **Rack row** and a **Playlist lane** in the frozen state: a "Frozen" chip with an icon, the instrument name dimmed, controls that can't work while frozen are disabled with a reason, and an **Unfreeze** key.
   - The **freezing** state (rendering, with progress) and **can't freeze** (the reason in plain words).
   - A chip for features that live in the Full version (**"On PC"**), used wherever Lite shows something it can't do, such as stems.

---

## Part C: what to hand back

- The new screens as images, plus static HTML, in the same folder structure as before (`screens/`, `html/static/`), with `screens/INDEX.md` extended.
- Specs for any **new** component or state, added to `specs/components.md` in the same format (sizes, states, the tap alternative, keyboard behaviour).
- Any new token, with the reason, in `specs/token-notes.md`. The aim is none.
- An updated `specs/open-questions.md`: assumptions made, and what is still not designed.

Commit to the same branch of the design repository, and tell Claude Code the commit.
