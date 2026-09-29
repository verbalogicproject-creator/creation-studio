# Synth tab design handoff (source for M4)

**Source:** Claude design, repo `verbalogicproject-creator/Design`, branch `claude/synth-tab-mobile-design-dw83mm`, pinned at commit **`615e2cc`** (the first version was `d00335ea55`; the Lite add-on of 2026-09-29 added 19 screens and `specs/lite.md`) (folder `creation-studio-design/`). About 60 screens as PNG + static HTML, `tokens/tokens.{json,css}` (prefix `--cs-`), `specs/components.md`, `specs/structure.md`, `specs/open-questions.md`. Google Stitch is making a second design; M4 starts with a comparison of the two.

**Where the files are:**
- In this repo: [`claude/tokens/`](claude/tokens/), [`claude/specs/`](claude/specs/) (components, structure, token notes, open questions) and [`claude/screens-INDEX.md`](claude/screens-INDEX.md).
- The full design (64 screens as PNG, the static HTML of every screen, `synth.css`, fonts) is a clone of the design repo at `~/creation-studio-data/design/claude-design/creation-studio-design/`. It is outside git because of its size (18 MB).

The design matches the engine and song model already built: revision badge ("saved r12") = M2a revisions; "LOST ×2" = the audio-lost indicator; CPU meter = improvement B; MOOG / TPT filter switch = the M3 filter A/B; automation clips on the playlist = R11; locked sections; make unique; consent and AI-spend sheets = S0 rules.

## Claude vs Stitch (compared 2026-09-29): Claude's design is the base

Stitch's export: 25 screens (`stitch/*.jpg`, originals in `~/creation-studio-data/design/stitch_creation_studio_synth_tab.zip`) and two direction docs (`stitch/*-DESIGN.md`).

| | Claude | Stitch |
|---|---|---|
| Coverage | ~60 screens + tokens + component specs + structure + open questions | 25 screens, no specs |
| Palette | our slate tokens, extended with notes | drifted to a Material-generated navy (`#07151e`); tape labels switch between serif and marker |
| Phone rules | 44 px targets, tap alternative for every drag, contrast checked | very small text, truncated labels ("SUB-KIC…"), a half-empty rack grid |
| Honesty | matches the engine (LOST badge, revisions, consent) | shows things we can't do ("Lyria co-producer: generate stem", "stem inference"), uses hardware brand names (909, TB-303, Virus) |

**Ideas worth taking from Stitch:** see [`stitch-ideas.md`](stitch-ideas.md). All 25 screens were reviewed with a "skip unless it clearly helps the hybrid" bar; 11 ideas survived. Agreed with the user: MONO/DIM monitor keys (M5), duck curve + gain-reduction readout (M5), automation shape stamps (R11), per-note Slide (schema field added in M2b; sound in M3, editing in M6), release report + more export options (M7), pattern search/filter (M6), preset A/B (M4), note name beside Hz (M4), seeded Mutate (M11), and hearing alternatives for an unsure sung note (M8b). Items that were on the first short list but are already in Claude's design (clip popover, overview strip, kick scope/Trig, macro chips) come from Claude's design.

## Answers to the design's open questions (from decisions already made)

| # | Design assumption | Answer |
|---|---|---|
| 1 | Locked section: marker and blocks stay put when bars are inserted/deleted | Matches `Section.locked` (M2a). Stricter locks aren't needed; AI proposals must not edit inside a locked section (R2). |
| 2 | "AI takes are charged when they finish; a failed take says You weren't charged" | **Change the copy.** `billedCall` keeps a failed call's reservation as "charge uncertain" unless the provider refused it with a 4xx. Say "Refused, not charged" for 4xx and "May have been charged; kept in Costs" for server errors. |
| 3 | Voice/family audio to the cloud shows the consent sheet every time; can't be turned off for voice | Matches the privacy rule (sensitive flag, consent per use). |
| 4 | Sing works locally; only "Polish with AI" sends audio | Matches. "Polish with AI" is new: it needs an endpoint that takes audio (none of Lyria's do; see R10), so keep it hidden until a provider supports it. |
| 5 | A new automation clip starts at the current value and covers the current pattern | Fine for R11. |
| 6 | Mixer: 8 insert slots, returns Verb/Delay, groups; master has no pan/mute/sends | Matches the compiler (M2b); 8 slots is a UI limit, the schema allows more. |
| 7 | Fold to scale for 44 px touch rows; desktop 22 px | Fine. |
| 8 | Audio needs one tap to start (Chrome autoplay) | Required anyway (StartAudio screen). |
| — | Export is free and on the device | True: rendering and encoding are local (Sol-1 transcode, Node export). |
| — | Recording delay 42 ms | Placeholder; the real value comes from loopback calibration (improvement G). |

## Before building M4
1. Compare the Claude and Stitch designs and pick one (or merge).
2. Map `--cs-` tokens onto the existing `styles.css` variables (`text-dim` changes value; see the design's `token-notes.md`).
3. Build the primitives first: **Key, Tape, Knob, Fader**. Most screens are made from them.
4. Not designed yet (build plainly or design later): tablet widths, landscape Rack/Patch/Mod, portrait automation editor, tempo-map editing, loop-region editing, the project list.

## New idea from the design: Morph (roadmap R12)
A scene-morph pad: four stored sounds on the corners; dragging between them blends every knob live; tapping a corner glides there over a musical length; "Ride" records the movement as automation. It is macros plus automation (M10 + R11), so it needs no new engine work.

## Lite add-on (design commit `615e2cc`, 2026-09-29)

It answers [`design-prompt-lite-addendum.md`](../../../design-prompt-lite-addendum.md): Drum Kit panel, drum step grid (portrait and landscape), sample picker (5 states), Lite Synth panel, Track FX sheet, shared reverb/delay/limiter, frozen states, the "On PC" chip, the Lite Rack with a budget line, and the sheet for opening a Full song. **No new tokens.** One new component (the drum pad) and two new states (frozen, profile badge). The spec is [`claude/specs/lite.md`](claude/specs/lite.md).

### Answers to its open questions

| # | The design assumed | Answer |
|---|---|---|
| 1 | Sing is left out of the Lite nav | **Put Sing back.** Sing an idea is part of Lite (phase P3). Its core is measured on the phone: 10 s of singing is transcribed in 1.0–1.6 s, and it runs while playback is stopped. The Lite nav becomes Rack · Playlist · Mixer · Roll · Drums · Keys + the Sing key |
| 2 | Audio tracks only from Lyria | **Also from My library** (existing takes, Freesound imports, Edit-tab renders). Recording audio from the microphone is not in Lite |
| 3 | 2 Lite Synth tracks, 6 voices each; 8 drum hits at once | Keep as the starting limits. Task A2 measures the cost per voice, and the limits then come from the numbers |
| 4 | Budget thresholds 75% and 90% | Placeholders. Use the measured costs (A2) and the buffer floor (LABS §23): "busy" when the floor starts to climb |
| 5 | Morph is off in a Full song on the phone; its recorded automation plays | Yes |
| 6, 15 | Unfreeze on the phone only for Lite instruments | Yes |
| 8 | Freesound needs a key on the app side; CC-BY credit is written automatically; CC-BY-NC is hidden | Yes to all three. The key stays on the server (Freesound is already proxied), and credits already exist in the Edit tab (`credits()` in `packages/edit`) |
| 9 | Fills apply to the bar shown | Yes, with "apply to the whole pattern" in the same menu |
| 10 | The landscape drum grid hides the nav rail | Yes |
| 12 | EQ bands at 120 Hz, 1 kHz, 7 kHz; duck up to 12 dB | Yes. The duck's default stays 3 dB (LABS §21) |
| 13 | "No Kick track" state for the Duck plate | Yes; any channel can be the duck source in the song model, the Lite UI offers the Kick |
| 16 | The On PC chip has no tap action | A tap explains in one line what the Full version does there. No "send link" for now |

### Still not designed
The Lite Synth preset list, undo/redo in the instrument panel headers, tablet widths, desktop versions of the Lite-only screens, and the draw-automation editor in portrait.
