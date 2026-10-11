# Plugin family bake-off: comparison (2026-10-11)

Two entries, from the same brief (`brief.md`):
- **Sol** (GPT-6.1 Sol, `xhigh`), "the outboard family": `sol/`.
- **Claude** (the coordinator), "glass and bezel": `claude/`.

Both open with **0 page errors**. Both are vector-sharp at 200 % (checked in Chrome with `~/pw/plugin-shots.mjs`). Neither needed the fix pass. By coincidence, both chose Barlow and both removed the corner screws.

The user said before the comparison that they like the Claude entry, so this is not a blind judgement. The scores below are the coordinator's, and the coordinator is also a contender.

## Scores (1–5)

| Rubric (brief §8) | Sol | Claude | Why |
|---|---|---|---|
| Product feel | 4 | 4 | Sol: a tidy outboard unit. Claude: the tinted bezel and engraved scales read as an instrument |
| Family | 5 | 4 | Sol tints the whole chassis (nickel, petrol, oxide, indigo), so its thumbnails are unmistakable. Claude tints only the bezel and wordmark, so the faces are subtler at 25 % |
| Signature display | 4 | 5 | Claude's glass is about 60 % of the face, with scales outside the glass and a large value readout. Sol's display is good, but its filter curve hides the resonance peak |
| Honesty and modulation | 5 | 4 | Sol shows "Set 1.42 kHz · Applied 1.58 kHz" in the header, a live value under the knob, and a full state matrix (rest, hover, focus, active, modulated, disabled). Claude shows verdigris arcs, live values, a dashed set curve and a "mark planned controls" toggle |
| Depth and light | 3 | 4 | Sol is flatter, with flat plates. Claude has a machined bezel and glass inset with one light |
| Type and words | 3 | 4 | Sol uses middle-dot meta strings ("Band 4 · Bell", "3.24 kHz · +3.5 dB"), a tell the brief bans. Claude has no dots, and words like "Lows kept" and "Starts on every note" |
| Harmony with the workspace | 4 | 4 | Both use amber close to `--pulse`. Sol's petrol filter is the furthest from the workspace greys |
| Buildability | 4 | 5 | Sol uses native `<select>` dropdowns (15 of them), cheap but web-looking inside a VST. Claude uses kit components only (knob, segments, latch, entry) |

**Totals:** Claude 34, Sol 32.

## Worth taking from Sol into the winner

1. **The band strip:** eight permanent band keys, each with its shape icon, frequency, channel (Stereo/Mid/Side) and an on lamp. You see the whole EQ without selecting anything. This is better than Claude's 1–8 buttons.
2. **Number entry boxes under knobs,** always visible. They are precise, and you type straight into them.
3. **"Set vs applied" in the display header,** whenever a cable moves a parameter.
4. **The kit state matrix** (rest, hover, focus, active, modulated, disabled for every control). It is the right spec format for PF2.
5. **Whole-chassis tint as an option,** if Claude's bezel-only tint proves too subtle on a busy screen.

**What not to take:** the native dropdowns, the middle dots, and the dashed borders on undo and redo.

## Proposed result (for the user to confirm)

Use **Claude's "glass and bezel"** as the base, with Sol's band strip, number entry boxes, set/applied header and state matrix. Decide the tint (bezel only, or the whole chassis) by seeing both in a workspace window. The result becomes `docs/design/plugin-spec.md` (PF2).
