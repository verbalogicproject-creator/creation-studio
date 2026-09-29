# Emergent insights: upgrades that showed up while building

Ideas that were **not planned**. They are candidates for the roadmap, not commitments. There are two kinds:

1. **Emergent insights (E):** a piece of the system was built, and it turned out to make something else cheap or possible.
2. **Third knowledge (T):** two components, connected or not, each do their own job. Seen together, they make a **third thing** that is a feature of neither. It is recognised more than designed: when you see it, it is obvious.

**Rules for this log**
- Log an idea only when it really emerged from the work. Nothing is added to fill the page.
- Each entry says where it came from, what it would give a producer, and why it is cheap now.
- Anyone can add one: the coordinator, a worker (in its task report), or the user.
- At each phase gate we read the log together and decide: schedule, keep, or drop.

**Status:** `idea` (logged) · `scheduled` (has a task) · `done` · `dropped` (with the reason).

## Emergent insights

| # | Insight | Emerged from | What it gives | Why it is cheap now | Status |
|---|---|---|---|---|---|
| E1 | **Pump a Lyria texture exactly on the kick.** Duck any audio block (a Lyria pad, a stem) from the kick's *note times*, sample-accurately | The note-scheduled duck (`songEvents`, `duck.ts`) and the finding that it does nothing for the short rolling bass (LABS §21): it matters for **sustained** sound | The classic psytrance pumping pad, tight to the grid, on AI audio. A normal sidechain compressor reacts late; this one knows the kick times in advance | The duck is already a gain ramp on any mixer strip. An audio channel only needs `duckFrom` set | idea |
| E2 | **Phone and PC share one song by exchanging commands.** Sketch on the phone, open on the PC, keep both in step | The command envelope: base revision + idempotency key + inverse (M2a) | The "phone = sketch pad, PC = studio" idea without copying files by hand, and without overwriting each other's edits | The envelope is already an optimistic-concurrency protocol; the server store already refuses stale revisions and replays retries. It needs a sync endpoint and a small merge rule | idea |
| E3 | **MIDI learn with no latency.** Turn a knob on the MIDI keyboard and it writes straight into the engine's parameter block | The shared-memory parameter block (`ring.ts`, `writeParam`) built for touch knobs | Hardware control of any parameter, the base for the planned FL Studio / MIDI controller work | A MIDI CC handler is a few lines: look up the slot, call `writeParam`. The engine side already exists | idea |
| E4 | **A live kick/bass fit indicator.** Warn when the kick's tail will mask the first bass note, from the kick's decay, the tempo and the pattern | Sol-4's low-end fixture (LABS §21): a 0.32 s kick decay masks the bass, 0.12 s is clean. The overlap can be computed from the parameters, without rendering | The most common psytrance mixing mistake is caught while you turn the knob, not after export | It is arithmetic on values the UI already has (decay, BPM, the first bass note's offset) | idea |
| E5 | **The PC as a render server for the phone.** The phone sends a song; the PC renders it in HQ, separates stems, and sends the result back | The engine runs in plain Node with no browser (`renderSongToFile`), and renders have an identity hash | Heavy work from a phone sketch: HQ export, stems and analysis while you are away from the desk | The render function, the identity hash and the asset library exist. It needs a job endpoint and the phone's UI for it | idea |
| E6 | **A vowel / formant voice instrument.** The synthetic singer made for testing is a small formant synth of its own | `renderSinger` in `packages/synth/src/sing/fixture.ts` (built only as a test fixture for Sing an idea) | A "vocal" lead or pad that follows notes, which fits psytrance leads, and can sing back what you hummed | The synthesis code exists in TypeScript; as an instrument it would be ported to a Faust module | idea |

## Third knowledge (A + B → a new third thing)

| # | Component A | Component B | The third thing | What it gives | Status |
|---|---|---|---|---|---|
| T1 | The blind A/B clips with a hidden key, made for the filter listening test (`audition-filter.ts`) | The engine renders the same song to the same samples every time (`renderSongToFile`, render identity) | **Blind-test anything.** Pick two versions of a sound, a mix or a master; the studio renders both, matches their loudness, hides which is which, and you choose by ear | Decisions without bias, and without endless re-testing: one listen, one answer. It works for kick settings, filters, masters, even two Lyria takes | idea |
| T2 | Note ids kept beside exported MIDI files (the sidecar in `midi.ts`) | Commands that change a song at a known revision (`commands.ts`) | **Round trip with FL Studio.** Export a part to FL, edit it there, bring it back: the notes are matched by id, and the changes arrive as one undoable command | Work on the same part in both places without losing edits made in either. A base for the FL companion | idea |
| T3 | The tempo map in the song model (`song.ts`, `time.ts`) | Beat and downbeat tracking of a Lyria take (the PC analysis service, task A6) | **The grid follows the take.** The song's tempo map is fitted to the AI performance, so the synths follow its push and pull | Lyria's human-like timing is kept, and our kick and bass play along with it. The opposite of stretching the take flat | idea |
| T4 | Saved versions of a song (`store.ts`) | The render identity: a hash of what the song sounds like (`render.ts`) | **Hear what changed.** Compare two versions and mark the bars that sound different; play any past version at once from the render cache | "What did I change yesterday?" answered by ear and by eye, and a way back to the version that sounded better | idea |
| T5 | The cost ledger: every paid call is recorded with its asset (`billedCall`) | Assets referenced by the song, with provider and parent (`AssetRef`) | **What a track cost.** Add up the API spend behind the assets a song actually uses | You know the real cost per track, which matters if the studio ever becomes a product or a service | idea |

Two earlier entries are also of this kind: **E1** (the note-scheduled duck + audio blocks → a pumping Lyria pad) and **E3** (the parameter block + Web MIDI → MIDI learn with no latency).

