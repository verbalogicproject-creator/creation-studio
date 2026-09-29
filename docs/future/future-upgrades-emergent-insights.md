# Emergent insights: upgrades that showed up while building

Ideas that were **not planned**. They are candidates for the roadmap, not commitments. There are two kinds:

1. **Emergent insights (E):** a piece of the system was built, and it turned out to make something else cheap or possible.
2. **Third knowledge (T):** two components, connected or not, each do their own job. Seen together, they make a **third thing** that is a feature of neither. It is recognised more than designed: when you see it, it is obvious.

## Rules for this log

- **Log only what really emerged.** Nothing is added to fill the page. More entries is not better.
- **Every entry is graded, and has a caveat.** The caveat says what is hard, what is already known elsewhere, or what would make the idea fail.
- **No sugar-coating.** A weak idea is marked weak or dropped. An overstated claim is corrected in place, and the correction stays visible.
- Anyone can add an entry: the coordinator, a worker (in its task report), or the user.
- **Nothing here enters the plan before the first result (phase P2) exists.** At each phase gate we read the log together and decide: schedule, keep, or drop.

**Grades**

| Grade | Meaning |
|---|---|
| **A** | A diamond: clear value for a producer, cheap because of what is already built, and not obvious |
| **B** | Solid, but it costs more than it first looked, or part of it is hard |
| **C** | Minor, or valuable only in some situations |
| **D** | Weak, overstated, or not really an insight |

**Status:** `idea` (logged) · `scheduled` (has a task) · `done` · `dropped` (with the reason).

## Emergent insights

| # | Grade | Insight | Emerged from | What it gives | Caveat | Status |
|---|---|---|---|---|---|---|
| E1 | **A** | **Pump a Lyria texture exactly on the kick.** Duck any audio block (a Lyria pad, a stem) from the kick's *note times*, sample-accurately | The note-scheduled duck (`songEvents`, `duck.ts`), and the finding that it does nothing for the short rolling bass (LABS §21): it matters for **sustained** sound | The psytrance pumping pad, tight to the grid, on AI audio, set up automatically from the kick pattern | Volume ducking is a known technique (producers use volume-shaper plugins for it), so the idea is not new. Ours is automatic and exact. It is nearly free: an audio channel only needs `duckFrom` | idea |
| E2 | **B** | **Phone and PC share one song by exchanging commands** | The command envelope: base revision + idempotency key + inverse (M2a) | Sketch on the phone, continue on the PC, without copying files by hand | **Corrected:** I first wrote that it needs "a small merge rule". That is true only when **one device edits at a time** (push or pull with a revision check). Two devices editing at once is a hard problem, and is not proposed | idea |
| E3 | **D** | **MIDI learn through the parameter block.** A hardware knob writes into the engine's parameter slots | The shared-memory parameter block (`ring.ts`, `writeParam`) | Hardware control of any parameter | **Corrected:** I first called this "no latency". That is wrong. A change is heard after the buffered audio has played (about 200 ms), the same as a touch knob. Immediate response needs the live path (task A8). Also, MIDI learn was always going to be needed for the Input task, so this is an implementation note and not an insight | dropped as an insight; kept as a note for task B11b |
| E4 | **A** | **A live kick/bass fit indicator.** Warn when the kick's tail will mask the first bass note, from the kick's decay, the tempo and the pattern | Sol-4's low-end fixture (LABS §21): a 0.32 s kick decay masks the bass, 0.12 s is clean. The overlap can be computed from the settings, without rendering | The most common psytrance low-end mistake is caught while you turn the knob | It works from the settings only for **our own** kick and bass modules. A sampled kick needs a measurement of the audio | idea |
| E5 | **B** | **The PC as the phone's engine room.** The phone is the hands and ears; the PC (or a server) renders the heavy channels. Two forms: **remote freeze** (the server renders a channel to audio, the phone downloads and plays it) and **live streaming** (the server renders ahead and streams into the phone's buffer) | The engine runs in plain Node with no browser (`renderSongToFile`, `RenderAhead`), and the transport is a buffer that does not care who fills it | An Android DAW that can produce **full songs**, past the phone's CPU limit. Also HQ export, stems and AI models from a phone sketch | **Re-graded from C to B on 2026-09-29**, after the user asked whether a server could bypass the phone's limits: I had seen it only as a convenience. What it can't do: live playing stays on the phone (a network round trip is too slow for it), and it needs a connection. Costs: the page must be served over **HTTPS** when it is not on `localhost` (browsers require it for the audio engine), plus a private VPN and the token, so the studio is never on the open internet. Live streaming is a bet because of network jitter, and needs a go/no-go test. Remote freeze is the safe form. The user's own PC is a better server than a rented one: stronger, with a GPU, and already paid for | idea; try remote freeze after the first result |
| E6 | **D** | **A vowel / formant voice instrument** | `renderSinger`, the synthetic singer written as a test fixture | A "vocal" lead or pad | Weak. A fixture made to test pitch tracking is not instrument quality, formant synths already exist, and the musical value is unproven | dropped, unless a listening test says otherwise |

| E7 | **A** | **Type a note name into any frequency field.** "F1" in the kick's Tune or the bass cutoff gives that note's frequency | Worker B, task B1: the number-entry parser (`controls/logic.ts`) sits next to `noteName`/`toMidi` from the synth core | A kick and bass tuned to the key of the track without a calculator; the design's "Snap to note" key becomes one line | Small. It only makes sense on fields measured in Hz. It needs the song's tuning reference (440 Hz by default) | idea |
| E8 | **C** | **One place where every live control move passes** (`liveParam()` in the Synth tab's audio session), with the transport position beside it | Worker B, task B1 | The hook for "Ride": record knob moves as an automation curve | Not a new feature: Ride is already planned with the Morph pad and draw automation (tasks A4, B10). This is a note on where to build it | note for B10 |

| E9 | **A** | **Per-step parameter locks.** A note can carry its own cutoff, decay or level: a parameter event stamped on the note's frame | Worker A, task A1: the parameter glide jumps to its target at a note start, and the engine applies parameter events on exact frames | Accents and filter moves per 16th on a rolling bass or an acid line, as on hardware step sequencers. A strong fit for psytrance | It works per **instrument**, not per voice: on a chord, all voices share the value. So it is for bass and lead lines. It needs a per-note field in the song schema | idea |
| E10 | **B** | **Envelope times can move while a note sounds**, without a jump | Worker A, task A1: the integrating envelopes (`adsrI`, `arI`) | Sweep a kick's decay from tight to long across a build-up; Morph and automation can include attack, decay and release | An enabler, not a feature of its own. It makes Morph (task A8) and automation (A4) cover more parameters | note for A4, A8 |
| E11 | **B** | **An early warning before dropouts.** The buffer floor climbing means the phone is losing headroom | Worker A, task A1: `floorMs`, `bufferedMs` and the dropout count in the transport's stats | A "freeze this track" hint before the sound breaks, and a starting floor remembered per device | The floor reacts after the first dropout, so the first one still happens. Combined with the measured CPU per module (task A2) it could warn before | idea; use in the CPU meter |

## Third knowledge (A + B → a new third thing)

| # | Grade | Component A | Component B | The third thing | Caveat | Status |
|---|---|---|---|---|---|---|
| T1 | **A** | The blind A/B clips with a hidden key, made for the filter listening test (`audition-filter.ts`) | The engine renders the same song to the same samples every time (`renderSongToFile`) | **Blind-test anything.** Pick two versions of a sound, a mix or a master. The studio renders both, matches their loudness, hides which is which, and you choose by ear. One listen, one answer | Blind-test plugins exist, so the idea is not new. Having it on every decision inside the studio is rare. It needs the loudness matching to be right, or the louder one wins | idea |
| T2 | **B** | Note ids kept beside exported MIDI files (the sidecar in `midi.ts`) | Commands that change a song at a known revision (`commands.ts`) | **Round trip with FL Studio.** Export a part, edit it in FL, bring it back as one undoable command | **Corrected:** I first wrote "the notes are matched by id". FL Studio will not keep our ids, and the sidecar matches by order, which breaks when notes are added or deleted in FL. Returning notes must be matched by pitch and position, which is imperfect. Medium effort | idea |
| T3 | **C** | The tempo map in the song model (`song.ts`, `time.ts`) | Beat and downbeat tracking of a Lyria take (task A6) | **The grid follows the take.** The tempo map is fitted to the AI performance, so the synths follow its timing | Psytrance wants a rigid grid, so this is for cinematic and organic material only. A moving tempo also affects tempo-synced delays and patterns, and that path is only lightly tested | idea, low priority |
| T4 | **B** | Saved versions of a song (`store.ts`) | The command log, and the render identity (`render.ts`) | **See and hear what changed** between two versions | **Corrected:** I first implied the hash gives a per-bar comparison. It covers the whole song. Showing **what was edited** is cheap, from the command log. Showing **what sounds different** needs a render of both versions and a comparison per bar | idea |
| T5 | **C** | The cost ledger (`billedCall`) | Assets referenced by the song (`AssetRef`) | **What a track cost** in API spend | Easy, but it has business value only, no musical value | idea, low priority |

| T6 | **B** | The parameter specs and tapers of the controls (`controls/logic.ts`, `params.ts`) | Stable control ids (`data-ctl`) on every control | **Hardware mapping for every control, with no code per control.** A MIDI controller number maps to a control id; the value goes through the same spec, and releasing commits through the same one-gesture path. The mapping can be saved with the project | Found by Worker B. It makes MIDI learn generic, which serves the MIDI keyboard and the FL controller plans. The response time is the same as a touch knob (see E3); immediate response still needs the live path | idea; use in task B11b |
| T7 | **B** | The pure gesture functions of the controls (`dragStart`, `dragMove`, `dragEnd`) | The command log with inverses (`store.ts`) | **Replay a touch session.** A recorded stream of touches replays into the store in Node, so a control that misbehaved on the phone becomes a repeatable test | Found by Worker B. The value is for development, not for the producer. Its second half (a "gesture library" of automation shapes) is weaker: the shape stamps in task B10 cover it | idea, development tool |
| T8 | **B** | Every edit kept with its inverse and revision (`store.ts`) | Playback of the same bar | **Hear what one edit did.** Apply the inverse, play the bar, redo, play it again | Found by Worker B. It overlaps with T1 (blind test) and T4 (hear what changed); the three should become one feature, not three | idea; merge with T1 and T4 |

| T9 | **B** | The parameter glide in the DSP | The pitch contour from Sing an idea (`packages/synth/src/sing`) | **Sung slides.** A sung glissando becomes a slide note (as on a 303) instead of stepped notes | Found by Worker A. It needs the slide to exist in the bass (task A3) and a rule for when a sung glide is a slide and when it is two notes | idea; consider in task B8 |

E1 is also third knowledge: the note-scheduled duck + audio blocks.

Two reported insights were not logged as new entries, because they repeat earlier ones: "playback of recorded knob moves is exact" (it is E8, the hook for Ride), and "a live CPU budget meter" (it is improvement B in the plan, now with the buffer numbers of E11).
