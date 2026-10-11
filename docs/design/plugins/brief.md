# Design bake-off brief: the plugin family (2026-10-11)

Two designers each design **one plugin family**: GPT-6.1 Sol, and Claude Opus 5.5 (the coordinator). Each delivers two plugin faces (Pro EQ and Pro Filter) and a control-kit sheet, all from this same brief. The user then picks one design or asks for a hybrid, and the result becomes `docs/design/plugin-spec.md`. Work alone, and do not look at the other entry.

## 1. Subject, audience, job

- **Subject:** a line of effect plugins made by one producer for psytrance.
  - **Today** they run inside Creation Studio, a browser studio, where each plugin face sits in a floating window of the workspace.
  - **Later** the same web editor ships inside real CLAP/VST3 plugins, opened in FL Studio's plugin window. The face must therefore look like a product, not like a panel of the app around it.
- **Audience:** one producer, in long sessions with a mouse, on monitors from 1920×1080 to 2560×1440. They know FabFilter, Kilohearts and Soundtoys plugins well.
- **The job of a face:**
  - read the sound at a glance (the curve, the response, the movement);
  - make precise moves with the mouse, by dragging on the display or with the knobs;
  - show what a cable or the host automation is doing to a parameter right now.

## 2. Where the look comes from

**Inspiration.** `reference/` holds a Google Stitch set (read `reference/README.md`). It is inspiration only:
- drop the "Aurelia" name;
- copy no layout one to one;
- make something better and more fitting.

**What is worth keeping from it:**
- machined layers: recessed display wells, raised plates and knobs, all lit from one direction (top left, the same light as the workspace);
- bronze and champagne legends, with amber for signal;
- one large signature display over a control deck;
- a preset strip with A/B.

**What to fix (the Stitch tells):**
- fake telemetry ("64-bit precision", "core temp", "serial no", "all systems nominal", "calibrated");
- tracked all-caps monospace labels on everything;
- "01 /" and "BAY 01 //" numbering;
- glow halos;
- a made-up "Master bus I/O" sidebar;
- bypass, oversampling and other controls our DSP does not have;
- prose in labels ("Tape runaway limiter").

**Harmony with the workspace.** The faces sit inside workspace windows that use these tokens (`docs/design/workspace-spec.md` §1):

| Token | Value |
|---|---|
| bench | `#292D30` |
| face | `#3A3F43` |
| well | `#22272B` |
| paper | `#E8ECEB` |
| pulse | `#E9BD67` (amber) |
| pitch | `#8EB9D4` (blue) |
| fault | `#F1A091` |

The plugin family has **its own identity**: it does not reuse those as its palette. But it must not clash with them. Its signal colour sits close to the workspace amber, and its darks sit near the workspace's.

## 3. The family rules (decided by the user)

**One family, each plugin with its own accents.**
- **Shared across the family:**
  - one chassis;
  - one control kit: a knob in two sizes, a stepped switch or segment selector, a latching button, number entry, a meter, a preset strip with A/B, undo and redo;
  - one display style;
  - one type system.
- **Different per plugin:**
  - **a faceplate tint or material.** Each entry proposes one for the EQ, the Filter, Grind and Squash; the four must be told apart at thumbnail size;
  - **a signature display:** the EQ curve over a spectrum; the filter's response with its cutoff/resonance point; for Grind the transfer curve; for Squash the bands.
- **A family mark:** a small wordmark slot with the plugin's name ("Pro EQ", "Pro Filter"). Leave out any vendor name; the user will name the line later. Do not invent a brand.

## 4. Plugin realities (hard constraints)

- **Fixed size, not responsive.** Propose one base size (around 900×560) and draw it at that size. The face scales as a whole at **100, 125, 150 and 200 %**: use vector drawing, with no raster textures that blur at 200 %.
- **Host-owned things stay out of the plugin.** No I/O sidebar, no oversampling, no global bypass, unless a parameter exists for it (Pro EQ does have `bypass` and `output`; the Filter has `mix` and `level`).
- **Cable ports.** In the studio, any parameter can be cable-driven. Show:
  - a small **port anchor** on each parameter with a `data-port="<param>"` attribute, visible in studio mode and hidden in VST mode (a toggle on the page);
  - a parameter **under modulation**: an arc or band showing the cable's range, and a live value that moves while the set value stays put.
- **Interaction:** dragging and Shift for fine moves; double-click to reset; the wheel on hover; click a value to type it. Show typed entry on at least one value.
- **Accessibility:**
  - visible keyboard focus;
  - text contrast ≥ 4.5:1 (legends included);
  - `prefers-reduced-motion` respected;
  - legends ≥ 11 px at 100 %.
- **Type:**
  - one family, or two clearly distinct ones, chosen for a hardware product;
  - not Inter, Roboto or the system UI, and not the workspace's IBM Plex Sans as-is;
  - labels in sentence case, or engraved small caps if you can justify the hardware reason in `DESIGN.md`, but never tracked all-caps on everything;
  - numbers in tabular figures;
  - no monospace for labels.
- **Motion:** only the answer to an action, or information (the spectrum, meters, a modulated value). No entrance animation.
- **No neon, no glow for its own sake, no gradient washes, no identical cards.**

## 5. Real content (every control must be a real parameter or a planned one)

**Pro EQ** (`apps/web/public/wam/proeq/descriptor.json`):
- 8 bands, each with:
  - `on`;
  - `type`: Bell, Low shelf, High shelf, Low-pass, High-pass, Notch;
  - `freq` (10 Hz–22 kHz);
  - `gain` (±24 dB);
  - `q` (0.1–18);
  - `slope` (bands 1 and 8: 6/12/18/24/36/48 dB/oct; the others 6/12);
  - `stereo`: Stereo, Mid, Side.
- Global `output` (±24 dB) and `bypass`.
- A live spectrum of the signal behind the curve.

Show an example state: band 1 a high-pass at 32 Hz, 24 dB/oct; band 2 a low shelf at 95 Hz, +1.2 dB on Mid; band 3 a bell at 340 Hz, −1.8 dB, Q 2.1; band 4 a bell at 3.24 kHz, +3.5 dB, Q 1.4 (selected); band 7 a high shelf at 11.8 kHz, +2 dB on Side; the other bands off.

**Pro Filter** (`profilter/descriptor.json`), today:
- `character`: Clean, Ladder;
- `type`: Low-pass, High-pass, Band-pass, Notch, Peak;
- `slope`: 12, 24 dB;
- `cutoff`: 20 Hz–20 kHz;
- `reso`: 0–1;
- `drive`: 0–24 dB;
- `spread`: −1 to 1 (stereo cutoff offset);
- `mix`: 0–1;
- `level`: −24 to +12 dB.
- A cutoff/resonance point is dragged on the display.

**Pro Filter, planned** (Stage B+ and C, `docs/reviews/implementation-plan-2026-10-11.md` P3.4 and P3.4c). Draw the face in this **target state**, so the UI is built once:
- more types: Comb, Formant (vowels a, e, i, o, u), Phaser;
- a 6 dB slope;
- a Stereo/Mid/Side mode;
- a **vowel A→B pair** with a morph amount (A = u, B = a says "wow");
- drive `style` (soft, warm, hard, fold) with pre or post placement;
- **Keep lows**: a crossover frequency below which the signal bypasses the filter;
- a note envelope (attack, decay, sustain, release and depth to cutoff), triggered by notes.

**Grind and Squash** (thumbnails on the kit sheet only; the Wob track's next effects):
- **Grind:** soft, hard, fold, crush and rectify; drive; pre/post tone; mix.
- **Squash:** three bands with LR4 crossovers; up and down depth per band; time; mix.

**Words:** say "Cutoff", not "Cutoff frequency (Hz)". Show one empty state: the Pro EQ with no band on ("Double-click the curve to add a band"). Show one error: a preset that fails to load ("This preset is from a newer Pro Filter. Update the plugin to open it.").

## 6. Deliverables (in your own folder only)

`docs/design/plugins/<your-id>/` (`sol` or `claude`):
1. **`pro-eq.html`** and **`pro-filter.html`**:
   - Each is one self-contained file: inline CSS and JS; fonts only from Google Fonts; no other network; no external images.
   - The face is drawn at its base size, centred on a neutral page.
   - A small page toolbar outside the face switches the scale (100/125/150/200 %), the studio/VST mode (port anchors) and the empty or error state.
   - Dragging on the display and dragging a knob should work.
   - A fake but plausible animated spectrum is welcome (stop it under reduced motion).
2. **`kit.html`:** the control kit (every control in rest, hover, focus, active, modulated and disabled states), the type scale, the tokens as swatches, and four thumbnail faces side by side (EQ, Filter, Grind, Squash) at 25 %, to prove the family reads as one line with four tints.
3. **`DESIGN.md`:**
   - **The tokens:** 6–8 named hex values with their jobs; the per-plugin tints; the type faces, roles and scale; spacing; elevation; light.
   - **The base size and the scaling rule.**
   - **The layout concept**, with ASCII sketches of both faces.
   - **Principles:** 3–5 sentences, and where you spent the boldness.
   - **"First plan → changed to → because"**: at least three entries.
   - **How it maps to code:** a `.pf` root with its own CSS variables; kit components; one `ParamBridge` (`spec`, `get`, `set`, `begin`/`end` gestures, `subscribe`, an analysis feed, presets, `scale`); no app stores.

**Process** (from the frontend-design guide):
1. Write the tokens and layout in `DESIGN.md` first.
2. Review them against this brief and the Stitch tells, and record what you revised.
3. Then build. Watch CSS specificity.
4. Remove one accessory before you finish, and name it.

**Your starting lens** (interpret it freely; never copy a brand):
- **sol:** boutique outboard. The rack unit as an object: milled faceplate, stamped legends, the calm of measuring equipment.
- **claude:** the instrument's display. The curve is the plugin; the hardware is the bezel that frames it, like a lab analyser crossed with a console module.

## 7. Rules

- Write only inside `docs/design/plugins/<your-id>/`. Do not touch app code, other docs or the other entry. Install nothing. Open no browser.
- Workers that can commit commit their files; Codex leaves them uncommitted and lists them. Never push.
- End with a short report: the files, the bold idea, the accessory removed, and what you would change with more time.

## 8. How the two are judged

The two entries are shown blind as A and B, with the coordinator's scores.
1. **Product feel:** would a producer believe this is a plugin they paid for? Does it fit psytrance work?
2. **Family:** the four thumbnails read as one line, yet each is recognisable.
3. **The signature display** reads the sound at a glance; dragging on it is obvious.
4. **Honesty:** every control is real or planned; nothing is fake telemetry; modulation and cable ports are clear.
5. **Depth and light:** one light, machined but quiet, sharp at 200 %.
6. **Type and words:** a deliberate scale, tabular numbers, sentence case, a useful empty state and error.
7. **Harmony** inside the workspace window, and the Stitch tells avoided.
8. **Buildability:** tokens become CSS variables, and the kit becomes React components behind one bridge.
