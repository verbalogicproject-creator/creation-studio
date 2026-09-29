// A tempo or loop edit while playing (task A2, left open by A1b): the render restarts at the audible
// position. The tempo map and the loop are what turns playback beats into frames and into notes, so a
// change of either cannot be sent as a value or a note edit; the buffered audio and the render cursor
// still count with the old one.
import { describe, expect, it } from "vitest";
import { audibleFrame, beatAt, compileSong, createShared, EngineCore, FLAG, load, playerQuantum, RenderAhead, restartBeat, RING, secondsAt, Song, songEvents, timingChanged, views, writeParam, type EngineEvent, type PlayerState, type RenderAheadInit, type SongInput } from "../src/index.ts";
import { installedModules, loadModules } from "../src/node/index.ts";

const SR = 48000;
const CAP = 131072;
const inst = (type: string) => ({ nodes: [{ id: "inst", module: { id: type, version: "0.1.0" }, state: { params: {} } }] });

type Over = { tempo?: { beat: number; bpm: number }[]; loop?: { enabled: boolean; start: number; end: number }; meter?: { beat: number; numerator: number; denominator: number }[]; kickVol?: number; swing?: number; bassInserts?: unknown; noteEdit?: boolean };
function song(o: Over = {}): Song {
  // Sixteen beats, every beat different (the bass climbs), so a loop that wraps is audibly not the same as one that plays on.
  const kicks = Array.from({ length: 16 }, (_, i) => ({ id: `k${i}`, start: i, duration: 0.25, pitch: 36, velocity: 1 }));
  const basses = Array.from({ length: 16 }, (_, i) => ({ id: `b${i}`, start: i + 0.25, duration: 0.5, pitch: 31 + i, velocity: 0.9 }));
  const kick = { id: "kick", name: "Kick", kind: "instrument", instrument: inst("kick"), volDb: o.kickVol ?? 0 };
  const bass = { id: "bass", name: "Bass", kind: "instrument", instrument: inst("psybass"), duckFrom: { channel: "kick", depthDb: 6, attackMs: 5, releaseMs: 500 }, ...(o.bassInserts ? { inserts: o.bassInserts } : {}) };
  const input: SongInput = {
    schemaVersion: 1, id: "t", title: "T", created: "x", updated: "x",
    channels: [kick, bass],
    patterns: [{ id: "roll", kind: "midi", name: "Roll", lengthBeats: 16, notes: { kick: o.noteEdit ? [] : kicks, bass: basses } }],
    lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "roll", start: 0, length: 32 }] }],
    ...(o.tempo ? { tempo: o.tempo } : {}), ...(o.loop ? { loop: o.loop } : {}), ...(o.meter ? { meter: o.meter } : {}), ...(o.swing !== undefined ? { swing: o.swing } : {}),
  } as SongInput;
  return Song.parse(input);
}
const bpm = (n: number) => ({ tempo: [{ beat: 0, bpm: n }] });
const frameOf = (s: Song, beat: number) => Math.round(secondsAt(s.tempo, beat) * SR);

function setup(s: Song, extra: Partial<RenderAheadInit> = {}) {
  const v = views(createShared(CAP));
  const infos = installedModules();
  const modules = loadModules(infos.keys());
  const ra = new RenderAhead(v, { song: s, modules, infos, sampleRate: SR, chunk: 512, ...extra });
  return { v, ra };
}
const inner = (ra: RenderAhead) => ra as unknown as { core: EngineCore; songFrame: number; sentTo: number };
const epoch = (v: ReturnType<typeof views>) => Atomics.load(v.flags, FLAG.EPOCH);

/** Play `frames` through the real player quantum (with the Worker's step in between), like a running transport. */
function play(v: ReturnType<typeof views>, ra: RenderAhead, frames: number) {
  Atomics.store(v.flags, FLAG.PLAYING, 1);
  const st: PlayerState = { fade: 0, lastPanic: 0 };
  const out = [new Float32Array(128), new Float32Array(128)];
  const from = audibleFrame(v);
  for (let guard = 0; audibleFrame(v) - from < frames && guard < 50000; guard++) {
    ra.step();
    playerQuantum(v, out, 128, st);
  }
  Atomics.store(v.flags, FLAG.PLAYING, 0);
  expect(audibleFrame(v) - from).toBeGreaterThanOrEqual(frames);
}

/** Fill the ring (nobody plays) until `frames` past the epoch start are rendered; the left channel from the epoch start. */
function rendered(v: ReturnType<typeof views>, ra: RenderAhead, frames: number) {
  Atomics.store(v.flags, FLAG.AHEAD_FRAMES, frames);
  Atomics.store(v.flags, FLAG.FLOOR_FRAMES, 0);
  ra.step();
  const start = load(v, RING.EPOCH_START), n = Math.min(frames, load(v, RING.WRITTEN) - start);
  return Float32Array.from({ length: n }, (_, i) => v.data[(start + i) & (v.cap - 1)]!);
}

/** What a direct engine gives for `s` from `beat` on, in the same 1-beat windows as the Worker. */
function direct(s: Song, beat: number, frames: number, extra: EngineEvent[] = []) {
  const c = compileSong(s, installedModules());
  const core = new EngineCore({ ...c.program, modules: loadModules(c.types) }, SR);
  const at = frameOf(s, beat);
  core.push(extra.map((e) => ({ ...e, frame: at + e.frame })));
  for (let w = beat; w < beat + 40; w++) core.push(songEvents(s, c, w, w + 1, SR));
  const out = [new Float32Array(frames), new Float32Array(frames)];
  core.render(at, frames, out);
  return out[0]!;
}
const sameSamples = (a: Float32Array, b: Float32Array, n: number) => {
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return `first difference at ${i}: ${a[i]} vs ${b[i]}`;
  return "same";
};
const peak = (a: Float32Array) => a.reduce((m, x) => Math.max(m, Math.abs(x)), 0);

/** The beat the transport computes: the audible frame, counted with the tempo the audio was rendered with. */
const heardBeat = (v: ReturnType<typeof views>, s: Song) => beatAt(s.tempo, audibleFrame(v) / SR);

describe("timing: what counts as a change", () => {
  const base = song();
  it("a tempo or loop change is one; the order of tempo points, a disabled loop's span and the meter are not", () => {
    expect(timingChanged(base, song(bpm(160)))).toBe(true);
    expect(timingChanged(base, song({ tempo: [{ beat: 16, bpm: 150 }, { beat: 0, bpm: 145 }] }))).toBe(true);
    expect(timingChanged(base, song({ loop: { enabled: true, start: 0, end: 8 } }))).toBe(true);
    expect(timingChanged(song({ loop: { enabled: true, start: 0, end: 8 } }), song({ loop: { enabled: true, start: 0, end: 16 } }))).toBe(true);
    expect(timingChanged(song({ tempo: [{ beat: 0, bpm: 145 }, { beat: 8, bpm: 150 }] }), song({ tempo: [{ beat: 8, bpm: 150 }, { beat: 0, bpm: 145 }] }))).toBe(false);
    expect(timingChanged(base, song({ loop: { enabled: false, start: 4, end: 12 } }))).toBe(false); // a disabled loop does nothing
    expect(timingChanged(base, song({ loop: { enabled: true, start: 8, end: 8 } }))).toBe(false); // nor does one with no length
    expect(timingChanged(base, song({ meter: [{ beat: 0, numerator: 7, denominator: 8 }] }))).toBe(false);
    expect(timingChanged(base, song({ swing: 0.4, kickVol: -3, noteEdit: true }))).toBe(false);
  });
});

describe("restartBeat: where the listener stays", () => {
  const a = song(), b = song(bpm(90));
  const looped = (start: number, end: number) => song({ loop: { enabled: true, start, end } });

  it("a tempo change keeps the same beat, whatever the tempo", () => {
    expect(restartBeat(a, b, 5.25)).toBe(5.25);
    expect(restartBeat(looped(4, 8), song({ ...bpm(200), loop: { enabled: true, start: 4, end: 8 } }), 10.5)).toBe(10.5); // playback beats run on through an unchanged loop
  });

  it("a loop change keeps the same song position while it is before the new loop's end", () => {
    expect(restartBeat(a, looped(4, 8), 6.3)).toBe(6.3); // inside the new loop
    expect(restartBeat(a, looped(4, 8), 2)).toBe(2); // before it: plays on into the loop
    expect(restartBeat(looped(4, 8), looped(4, 12), 10.5)).toBe(6.5); // 10.5 is 6.5 in the old loop, still inside the wider one
    expect(restartBeat(looped(4, 8), a, 10.5)).toBe(6.5); // loop switched off: stay where the song is
  });

  it("a position past the new loop's end restarts at the loop start", () => {
    expect(restartBeat(a, looped(0, 4), 9.4)).toBe(0);
    expect(restartBeat(a, looped(2, 8), 8)).toBe(2);
    expect(restartBeat(looped(4, 8), looped(0, 6), 7.5)).toBe(0);
  });
});

describe("a tempo change while playing restarts at the audible beat", () => {
  it("the notes after the change land where a fresh render of the new song from that beat puts them", () => {
    const a = song(bpm(145)), b = song(bpm(170));
    const { v, ra } = setup(a);
    ra.seek(3);
    play(v, ra, 30000);
    const heard = heardBeat(v, a); // the transport counts it with the OLD tempo, before it switches songs
    expect(heard).toBeGreaterThan(3.5);
    const e0 = epoch(v);
    expect(ra.setSong(b, false, heard)).toEqual({ rebuild: false, restarted: true });
    expect(epoch(v)).toBe(e0 + 1);
    // Same beat, not the same second: the new epoch starts at the frame the NEW tempo gives that beat.
    expect(load(v, RING.SONG_FRAME)).toBe(frameOf(b, heard));
    expect(load(v, RING.SONG_FRAME)).not.toBe(frameOf(a, heard)); // the old tempo would have put it elsewhere
    expect(beatAt(b.tempo, load(v, RING.SONG_FRAME) / SR)).toBeCloseTo(heard, 3);
    expect(inner(ra).sentTo).toBeCloseTo(heard + 0, 6);
    const got = rendered(v, ra, 60000);
    expect(sameSamples(got, direct(b, heard, 60000), 60000)).toBe("same");
    expect(peak(got)).toBeGreaterThan(0.05);
  });

  it("without atBeat the Worker reads the audible position from the ring, with the old tempo", () => {
    const a = song(bpm(145)), b = song(bpm(120));
    const { v, ra } = setup(a);
    ra.seek(2);
    play(v, ra, 25000);
    const heard = heardBeat(v, a);
    expect(ra.setSong(b)).toEqual({ rebuild: false, restarted: true });
    expect(beatAt(b.tempo, load(v, RING.SONG_FRAME) / SR)).toBeCloseTo(heard, 3);
    expect(sameSamples(rendered(v, ra, 40000), direct(b, heard, 40000), 40000)).toBe("same");
  });

  it("counting the beat with the new tempo, as the transport did before this fix, lands somewhere else", () => {
    const a = song(bpm(145)), b = song(bpm(170));
    const { v, ra } = setup(a);
    ra.seek(3);
    play(v, ra, 30000);
    const right = heardBeat(v, a), wrong = heardBeat(v, b);
    expect(Math.abs(wrong - right)).toBeGreaterThan(0.3); // 2+ beats in at a 17% faster tempo
  });

  it("a tempo change in the middle of the map (a second point) restarts too", () => {
    const a = song(bpm(145)), b = song({ tempo: [{ beat: 0, bpm: 145 }, { beat: 8, bpm: 160 }] });
    const { v, ra } = setup(a);
    ra.seek(6);
    play(v, ra, 30000);
    const heard = heardBeat(v, a);
    expect(ra.setSong(b, false, heard).restarted).toBe(true);
    expect(sameSamples(rendered(v, ra, 60000), direct(b, heard, 60000), 60000)).toBe("same");
  });

  it("keeps the live values (a moved fader) across the restart", () => {
    const a = song(bpm(145)), b = song(bpm(150));
    const { v, ra } = setup(a);
    ra.bind(0, "kick/strip", "gainDb");
    writeParam(v, 0, -12);
    ra.seek(1);
    play(v, ra, 10000);
    const heard = heardBeat(v, a);
    ra.setSong(b, false, heard);
    const want = direct(b, heard, 30000, [{ frame: 0, key: "kick/strip", param: "gainDb", value: -12, rampFrames: 0 }]);
    expect(sameSamples(rendered(v, ra, 30000), want, 30000)).toBe("same");
    expect(sameSamples(want, direct(b, heard, 30000), 30000)).not.toBe("same");
  });

  it("a tempo change together with a structural one is one restart", () => {
    const a = song(bpm(145)), b = song({ ...bpm(160), bassInserts: { nodes: [{ id: "verb", module: { id: "zita", version: "0.1.0" } }] } });
    const { v, ra } = setup(a);
    ra.seek(2);
    play(v, ra, 20000);
    const heard = heardBeat(v, a), e0 = epoch(v);
    expect(ra.setSong(b, false, heard)).toEqual({ rebuild: true, restarted: true });
    expect(epoch(v)).toBe(e0 + 1);
    expect(sameSamples(rendered(v, ra, 40000), direct(b, heard, 40000), 40000)).toBe("same");
  });
});

describe("a loop change while playing", () => {
  it("switching a loop on keeps the song position and then loops (wraps at the new end)", () => {
    const a = song(), b = song({ loop: { enabled: true, start: 4, end: 8 } });
    const { v, ra } = setup(a);
    ra.seek(6);
    play(v, ra, 12000);
    const heard = heardBeat(v, a);
    expect(heard).toBeGreaterThan(6.2);
    expect(heard).toBeLessThan(7.5);
    const e0 = epoch(v);
    expect(ra.setSong(b, false, heard)).toEqual({ rebuild: false, restarted: true });
    expect(epoch(v)).toBe(e0 + 1);
    expect(load(v, RING.SONG_FRAME)).toBe(frameOf(b, heard)); // the same song position
    const frames = 3 * 19862; // past the wrap at beat 8
    const got = rendered(v, ra, frames);
    expect(sameSamples(got, direct(b, heard, frames), frames)).toBe("same");
    // The loop is heard: what plays after the wrap is what plays from beat 4, not from beat 8 on.
    expect(sameSamples(got, direct(a, heard, frames), frames)).not.toBe("same");
  });

  it("a position outside the new loop restarts at the loop start", () => {
    const a = song(), b = song({ loop: { enabled: true, start: 0, end: 4 } });
    const { v, ra } = setup(a);
    ra.seek(9);
    play(v, ra, 10000);
    const heard = heardBeat(v, a);
    expect(heard).toBeGreaterThan(9);
    ra.setSong(b, false, heard);
    expect(load(v, RING.SONG_FRAME)).toBe(0);
    expect(sameSamples(rendered(v, ra, 40000), direct(b, 0, 40000), 40000)).toBe("same");
  });

  it("changing the loop bounds while inside a later cycle keeps the song position (playback beats run on)", () => {
    const a = song({ loop: { enabled: true, start: 4, end: 8 } }), b = song({ loop: { enabled: true, start: 4, end: 12 } });
    const { v, ra } = setup(a);
    ra.seek(10.5); // playback beat 10.5 is song position 6.5
    play(v, ra, 8000);
    const heard = heardBeat(v, a);
    const inLoop = 4 + ((heard - 8) % 4);
    ra.setSong(b, false, heard);
    expect(beatAt(b.tempo, load(v, RING.SONG_FRAME) / SR)).toBeCloseTo(inLoop, 3);
    expect(sameSamples(rendered(v, ra, 60000), direct(b, inLoop, 60000), 60000)).toBe("same");
  });

  it("switching a loop off keeps playing from the same song position", () => {
    const a = song({ loop: { enabled: true, start: 4, end: 8 } }), b = song();
    const { v, ra } = setup(a);
    ra.seek(9);
    play(v, ra, 8000);
    const heard = heardBeat(v, a);
    const at = 4 + ((heard - 8) % 4);
    ra.setSong(b, false, heard);
    expect(beatAt(b.tempo, load(v, RING.SONG_FRAME) / SR)).toBeCloseTo(at, 3);
    expect(sameSamples(rendered(v, ra, 60000), direct(b, at, 60000), 60000)).toBe("same");
  });
});

describe("edits that are not timing stay as A1b made them: no rebuild, no seek", () => {
  it("a value edit, a note edit, a swing edit and a meter edit change nothing about the engine or the epoch", () => {
    const a = song();
    const { v, ra } = setup(a);
    play(v, ra, 8000);
    const e0 = epoch(v), core0 = inner(ra).core, cursor = inner(ra).songFrame;
    for (const next of [song({ kickVol: -9 }), song({ noteEdit: true }), song({ swing: 0.5 }), song({ meter: [{ beat: 0, numerator: 7, denominator: 8 }] })]) {
      expect(ra.setSong(next, false, 1.5)).toEqual({ rebuild: false, restarted: false });
      expect(epoch(v)).toBe(e0);
      expect(inner(ra).core).toBe(core0);
      expect(inner(ra).songFrame).toBe(cursor);
    }
  });

  it("the same timing sent again is not a restart", () => {
    const { v, ra } = setup(song(bpm(150)));
    const e0 = epoch(v);
    expect(ra.setSong(song({ ...bpm(150), kickVol: -3 })).restarted).toBe(false);
    expect(ra.setSong(song({ tempo: [{ beat: 0, bpm: 150 }], loop: { enabled: false, start: 2, end: 6 } })).restarted).toBe(false);
    expect(epoch(v)).toBe(e0);
  });
});
