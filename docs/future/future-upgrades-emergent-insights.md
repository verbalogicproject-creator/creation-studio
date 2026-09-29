# Emergent insights: upgrades that showed up while building

Ideas that were **not planned**, and appeared only because a piece of the system was built and turned out to make something else cheap or possible. They are candidates for the roadmap, not commitments.

**Rules for this log**
- Log an idea only when it really emerged from the work. Nothing is added to fill the page.
- Each entry says where it came from, what it would give a producer, and why it is cheap now.
- Anyone can add one: the coordinator, a worker (in its task report), or the user.
- At each phase gate we read the log together and decide: schedule, keep, or drop.

**Status:** `idea` (logged) · `scheduled` (has a task) · `done` · `dropped` (with the reason).

| # | Insight | Emerged from | What it gives | Why it is cheap now | Status |
|---|---|---|---|---|---|
| E1 | **Pump a Lyria texture exactly on the kick.** Duck any audio block (a Lyria pad, a stem) from the kick's *note times*, sample-accurately | The note-scheduled duck (`songEvents`, `duck.ts`) and the finding that it does nothing for the short rolling bass (LABS §21): it matters for **sustained** sound | The classic psytrance pumping pad, tight to the grid, on AI audio. A normal sidechain compressor reacts late; this one knows the kick times in advance | The duck is already a gain ramp on any mixer strip. An audio channel only needs `duckFrom` set | idea |
| E2 | **Phone and PC share one song by exchanging commands.** Sketch on the phone, open on the PC, keep both in step | The command envelope: base revision + idempotency key + inverse (M2a) | The "phone = sketch pad, PC = studio" idea without copying files by hand, and without overwriting each other's edits | The envelope is already an optimistic-concurrency protocol; the server store already refuses stale revisions and replays retries. It needs a sync endpoint and a small merge rule | idea |
| E3 | **MIDI learn with no latency.** Turn a knob on the MIDI keyboard and it writes straight into the engine's parameter block | The shared-memory parameter block (`ring.ts`, `writeParam`) built for touch knobs | Hardware control of any parameter, the base for the planned FL Studio / MIDI controller work | A MIDI CC handler is a few lines: look up the slot, call `writeParam`. The engine side already exists | idea |
| E4 | **A live kick/bass fit indicator.** Warn when the kick's tail will mask the first bass note, from the kick's decay, the tempo and the pattern | Sol-4's low-end fixture (LABS §21): a 0.32 s kick decay masks the bass, 0.12 s is clean. The overlap can be computed from the parameters, without rendering | The most common psytrance mixing mistake is caught while you turn the knob, not after export | It is arithmetic on values the UI already has (decay, BPM, the first bass note's offset) | idea |
| E5 | **The PC as a render server for the phone.** The phone sends a song; the PC renders it in HQ, separates stems, and sends the result back | The engine runs in plain Node with no browser (`renderSongToFile`), and renders have an identity hash | Heavy work from a phone sketch: HQ export, stems and analysis while you are away from the desk | The render function, the identity hash and the asset library exist. It needs a job endpoint and the phone's UI for it | idea |
| E6 | **A vowel / formant voice instrument.** The synthetic singer made for testing is a small formant synth of its own | `renderSinger` in `packages/synth/src/sing/fixture.ts` (built only as a test fixture for Sing an idea) | A "vocal" lead or pad that follows notes, which fits psytrance leads, and can sing back what you hummed | The synthesis code exists in TypeScript; as an instrument it would be ported to a Faust module | idea |
