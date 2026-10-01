// Transport follow-ups (A1b): live values survive a seek, value edits reach the running engine
// without a rebuild, bind cannot lose a move, duck windows cost the same anywhere in playback,
// and the adaptive floor has a cap.
import { describe, expect, it } from "vitest";
import { compileSong, createShared, duckPoints, EngineCore, eventsBetween, FLAG, load, psyPattern, RenderAhead, RING, secondsAt, Song, songEvents, unroll, views, writeParam, type Compiled, type EngineEvent, type RenderAheadInit, type SongInput } from "../src/index.ts";
import { installedModules, loadModules } from "../src/node/index.ts";

const SR = 48000;
const CAP = 131072;
const inst = (type: string, params: Record<string, number> = {}) => ({ nodes: [{ id: "inst", module: { id: type, version: "0.1.0" }, state: { params } }] });
const fx = (type: string, id = "fx") => ({ nodes: [{ id, module: { id: type, version: "0.1.0" } }] });

type Over = { kickVol?: number; kickMute?: boolean; bassMute?: boolean; bassCutoff?: number; bassInserts?: ReturnType<typeof fx>; duck?: { depthDb: number; attackMs: number; releaseMs: number }; bassOnly?: boolean; blockLength?: number; extra?: Partial<SongInput> };
function song(o: Over = {}): Song {
  const p = psyPattern({ idPrefix: "p", bars: 1 });
  const kick = { id: "kick", name: "Kick", kind: "instrument", instrument: inst("kick"), volDb: o.kickVol ?? 0, mute: o.kickMute ?? false };
  const bass = { id: "bass", name: "Bass", kind: "instrument", instrument: inst("psybass", o.bassCutoff === undefined ? {} : { cutoff: o.bassCutoff }), mute: o.bassMute ?? false, duckFrom: { channel: "kick", ...(o.duck ?? { depthDb: 6, attackMs: 5, releaseMs: 500 }) }, ...(o.bassInserts ? { inserts: o.bassInserts } : {}) };
  return Song.parse({
    schemaVersion: 1, id: "t", title: "T", created: "x", updated: "x",
    channels: o.bassOnly ? [{ ...bass, duckFrom: undefined }] : [kick, bass],
    patterns: [{ id: "roll", kind: "midi", name: "Roll", lengthBeats: 4, notes: o.bassOnly ? { bass: p.bass } : { kick: p.kick, bass: p.bass } }],
    lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "roll", start: 0, length: o.blockLength ?? 16 }] }],
    ...o.extra,
  });
}

function setup(s: Song, extra: Partial<RenderAheadInit> = {}, cap = CAP) {
  const v = views(createShared(cap));
  const infos = installedModules();
  const modules = loadModules(infos.keys());
  const ra = new RenderAhead(v, { song: s, modules, infos, sampleRate: SR, chunk: 512, ...extra });
  return { v, ra, modules, infos };
}
/** Private state the tests look at. */
const inner = (ra: RenderAhead) => ra as unknown as { core: EngineCore; songFrame: number };
const epoch = (v: ReturnType<typeof views>) => Atomics.load(v.flags, FLAG.EPOCH);
const beatFrame = (beat: number, bpm = 145) => Math.round((beat * 60) / bpm * SR);

/** Fill the ring (nobody plays) until `frames` past the epoch start are rendered, then return the left channel from the epoch start. */
function rendered(v: ReturnType<typeof views>, ra: RenderAhead, frames: number) {
  Atomics.store(v.flags, FLAG.AHEAD_FRAMES, frames);
  Atomics.store(v.flags, FLAG.FLOOR_FRAMES, 0);
  ra.step();
  const start = load(v, RING.EPOCH_START), n = Math.min(frames, load(v, RING.WRITTEN) - start);
  return Float32Array.from({ length: n }, (_, i) => v.data[(start + i) & (v.cap - 1)]!);
}

/** What a direct engine gives for `s` from `beat` on, with extra events (values applied from the seek point). */
function direct(s: Song, beat: number, frames: number, extra: EngineEvent[] = []) {
  const c = compileSong(s, installedModules());
  const core = new EngineCore({ ...c.program, modules: loadModules(c.types) }, SR);
  const at = beatFrame(beat);
  core.push(extra.map((e) => ({ ...e, frame: at + e.frame })));
  for (let w = beat; w < beat + 32; w++) core.push(songEvents(s, c, w, w + 1, SR)); // the same 1-beat windows as the Worker
  const out = [new Float32Array(frames), new Float32Array(frames)];
  core.render(at, frames, out);
  return out[0]!;
}
const peak = (a: Float32Array, from = 0, to = a.length) => a.subarray(from, to).reduce((m, x) => Math.max(m, Math.abs(x)), 0);
const sameSamples = (a: Float32Array, b: Float32Array, n: number) => {
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return `first difference at ${i}: ${a[i]} vs ${b[i]}`;
  return "same";
};

describe("a seek keeps the values that were moved live", () => {
  it("a bound slot's value is still in force after a seek, exactly as a direct render that had it from that point", () => {
    const s = song();
    const { v, ra } = setup(s);
    const slot = 0;
    ra.bind(slot, "kick/strip", "gainDb");
    rendered(v, ra, 4096);
    writeParam(v, slot, -12);
    rendered(v, ra, 20000); // the move is applied at the next chunk that is rendered
    for (const beat of [0, 4]) {
      const e0 = epoch(v);
      ra.seek(beat);
      expect(epoch(v)).toBe(e0 + 1);
      const got = rendered(v, ra, 12000);
      const want = direct(s, beat, 12000, [{ frame: 0, key: "kick/strip", param: "gainDb", value: -12, rampFrames: 0 }]);
      expect(sameSamples(got, want, 12000)).toBe("same");
      // ... and it is not the song's own level (the fader would be at 0 dB).
      expect(sameSamples(got, direct(s, beat, 12000), 12000)).not.toBe("same");
    }
  });

  it("holds for a Faust parameter, and for panic (a seek to the same place)", () => {
    const s = song({ bassOnly: true });
    const { v, ra } = setup(s);
    ra.bind(3, "bass/inst", "cutoff");
    writeParam(v, 3, 3000);
    rendered(v, ra, 4096);
    ra.seek(1);
    const got = rendered(v, ra, 12000);
    const want = direct(s, 1, 12000, [{ frame: 0, key: "bass/inst", param: "cutoff", value: 3000, rampFrames: 0 }]);
    expect(sameSamples(got, want, 12000)).toBe("same");
    expect(sameSamples(got, direct(s, 1, 12000), 12000)).not.toBe("same"); // it does change the sound
  });

  it("the song's newer value wins over a live one for the same parameter", () => {
    const s = song();
    const { v, ra } = setup(s);
    ra.bind(0, "kick/strip", "gainDb");
    writeParam(v, 0, -96);
    rendered(v, ra, 4096);
    const next = song({ kickVol: -6 }); // the app committed a level to the song
    expect(ra.setSong(next).rebuild).toBe(false);
    ra.seek(0);
    const got = rendered(v, ra, 12000);
    expect(sameSamples(got, direct(next, 0, 12000), 12000)).toBe("same");
    expect(peak(got)).toBeGreaterThan(0.01);
  });

  it("a structural change keeps live values too, and forgets those of units that are gone", () => {
    const s = song();
    const { v, ra } = setup(s);
    ra.bind(0, "kick/strip", "gainDb");
    writeParam(v, 0, -96);
    rendered(v, ra, 4096);
    const next = song({ bassInserts: fx("zita", "verb") });
    const e0 = epoch(v);
    expect(ra.setSong(next, false, 0).rebuild).toBe(true);
    expect(epoch(v)).toBe(e0 + 1);
    const got = rendered(v, ra, 12000);
    const want = direct(next, 0, 12000, [{ frame: 0, key: "kick/strip", param: "gainDb", value: -96, rampFrames: 0 }]);
    expect(sameSamples(got, want, 12000)).toBe("same");
    expect(sameSamples(got, direct(next, 0, 12000), 12000)).not.toBe("same");
  });
});

describe("value edits reach the running engine without a rebuild", () => {
  it("a volume, mute and cutoff edit: no new epoch, the same engine, and the change is heard from the render cursor on", () => {
    const a = song();
    const { v, ra } = setup(a);
    rendered(v, ra, 4096);
    const e0 = epoch(v), core0 = inner(ra).core, cursor = inner(ra).songFrame;
    const b = song({ kickVol: -12, bassCutoff: 500, bassMute: false });
    expect(ra.setSong(b).rebuild).toBe(false);
    expect(epoch(v)).toBe(e0);
    expect(inner(ra).core).toBe(core0);
    const got = rendered(v, ra, 60000);
    const want = direct(a, 0, 60000, [
      { frame: cursor, key: "kick/strip", param: "gainDb", value: -12 },
      { frame: cursor, key: "bass/inst", param: "cutoff", value: 500 },
    ]);
    expect(sameSamples(got, want, 60000)).toBe("same");
    expect(peak(got, cursor + 3000, 60000)).toBeGreaterThan(0.005);
  });

  it("a mute edit silences the channel from the cursor on, while what was rendered before it is untouched", () => {
    const a = song({ bassOnly: true });
    const { v, ra } = setup(a);
    const before = rendered(v, ra, 8192);
    const cursor = inner(ra).songFrame;
    expect(ra.setSong(song({ bassOnly: true, bassMute: true })).rebuild).toBe(false);
    const all = rendered(v, ra, 30000);
    expect(sameSamples(all, before, before.length)).toBe("same");
    expect(peak(before)).toBeGreaterThan(0.01);
    expect(peak(all, cursor + 2000, all.length)).toBeLessThan(1e-6);
    // Unmuting brings it back.
    expect(ra.setSong(song({ bassOnly: true })).rebuild).toBe(false);
    const again = rendered(v, ra, 60000);
    expect(peak(again, inner(ra).songFrame - 4000, again.length)).toBeGreaterThan(0.005);
  });

  it("adding an insert effect or a channel is structure: it rebuilds", () => {
    const { v, ra } = setup(song());
    rendered(v, ra, 4096);
    const e0 = epoch(v), core0 = inner(ra).core;
    expect(ra.setSong(song({ bassInserts: fx("zita", "verb") }), false, 0).rebuild).toBe(true);
    expect(epoch(v)).toBe(e0 + 1);
    expect(inner(ra).core).not.toBe(core0);
    expect(ra.setSong(song({ bassInserts: fx("zita", "verb"), extra: { channels: [
      { id: "kick", name: "Kick", kind: "instrument", instrument: inst("kick") },
      { id: "bass", name: "Bass", kind: "instrument", instrument: inst("psybass"), inserts: fx("zita", "verb"), duckFrom: { channel: "kick", depthDb: 6 } },
      { id: "lead", name: "Lead", kind: "instrument", instrument: inst("psybass") },
    ] as SongInput["channels"] } }), false, 0).rebuild).toBe(true);
    expect(epoch(v)).toBe(e0 + 2);
    expect(Object.keys(ra.keys.channels)).toContain("lead");
  });

  it("removing a parameter (back to its default) needs a rebuild, since its default cannot be sent", () => {
    const { v, ra } = setup(song({ bassCutoff: 500 }));
    rendered(v, ra, 4096);
    expect(ra.setSong(song(), false, 0).rebuild).toBe(true);
  });

  it("a note edit needs no rebuild: windows not yet rendered come from the new song", () => {
    const { v, ra } = setup(song());
    rendered(v, ra, 4096);
    const e0 = epoch(v);
    const p = psyPattern({ idPrefix: "p", bars: 1 });
    const next = song({ extra: { patterns: [{ id: "roll", kind: "midi", name: "Roll", lengthBeats: 4, notes: { kick: [], bass: p.bass } }] } });
    expect(ra.setSong(next).rebuild).toBe(false);
    expect(epoch(v)).toBe(e0);
  });
});

describe("bind cannot lose a move", () => {
  it("a move made right after bind (before the Worker sees it) is applied", () => {
    const s = song();
    const { v, ra } = setup(s);
    rendered(v, ra, 4096);
    // The main thread: read the counter, send it with the bind, move the knob at once.
    const seq = Atomics.load(v.paramSeq, 5);
    writeParam(v, 5, -96);
    ra.bind(5, "master/strip", "gainDb", seq); // the Worker gets the message afterwards
    const got = rendered(v, ra, 30000);
    expect(peak(got, inner(ra).songFrame - 5000, got.length)).toBeLessThan(1e-6);
  });

  it("bind alone applies nothing, even when the slot holds an older value", () => {
    const s = song();
    const { v, ra } = setup(s);
    writeParam(v, 6, -96); // moved before anyone bound the slot
    const seq = Atomics.load(v.paramSeq, 6); // what bind() reads
    ra.bind(6, "master/strip", "gainDb", seq);
    const got = rendered(v, ra, 12000);
    expect(sameSamples(got, direct(s, 0, 12000), 12000)).toBe("same");
    // Without a counter the class reads it itself, with the same result.
    ra.bind(7, "master/strip", "gainDb");
    writeParam(v, 7, -96);
    ra.seek(0);
    expect(peak(rendered(v, ra, 12000), 4000)).toBeLessThan(1e-6);
  });
});

describe("duck events come from the window, not from beat 0", () => {
  // The previous songEvents, verbatim, as the reference.
  function oldSongEvents(s: Song, compiled: Compiled, from: number, to: number): EngineEvent[] {
    const unrolled = unroll(s);
    const frame = (beat: number) => Math.round(secondsAt(s.tempo, beat) * SR);
    const out: EngineEvent[] = [];
    for (const e of eventsBetween(s, from, to, unrolled)) {
      const key = compiled.channels[e.trackId]?.instrument;
      if (!key) continue;
      const vel = Math.max(1, Math.min(127, Math.round(e.velocity * 127)));
      out.push({ frame: frame(from + e.offset), key, midi: e.kind === "on" ? [0x90, e.pitch, vel] : [0x80, e.pitch, 0] });
    }
    for (const d of compiled.ducks) {
      const lookback = (d.attackMs + d.releaseMs) / 1000;
      const startSec = secondsAt(s.tempo, from), endSec = secondsAt(s.tempo, to);
      const hits = eventsBetween(s, 0, to, unrolled)
        .filter((e) => e.kind === "on" && e.trackId === d.from)
        .map((e) => secondsAt(s.tempo, e.offset))
        .filter((t) => t >= startSec - lookback && t < endSec)
        .sort((a, b) => a - b);
      const pts = duckPoints(hits, d);
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i]!;
        if (p.kind !== "set" || p.time < startSec) continue;
        out.push({ frame: Math.round(p.time * SR), key: d.strip, param: "duck", value: p.gain, rampFrames: 0 });
        let prev = p;
        for (let j = i + 1; j < pts.length && pts[j]!.kind === "ramp"; j++) {
          const r = pts[j]!;
          out.push({ frame: Math.round(prev.time * SR), key: d.strip, param: "duck", value: r.gain, rampFrames: Math.max(1, Math.round((r.time - prev.time) * SR)) });
          prev = r;
        }
      }
    }
    return out.sort((a, b) => a.frame - b.frame);
  }

  const long = { blockLength: 2400 };
  const cases: [string, Song][] = [
    ["plain", song(long)],
    ["a long duck release (three beats)", song({ ...long, duck: { depthDb: 9, attackMs: 20, releaseMs: 1200 } })],
    ["swing", song({ ...long, extra: { swing: 1, swingSubdivision: "8n" } })],
    ["a tempo map", song({ ...long, extra: { tempo: [{ beat: 0, bpm: 145 }, { beat: 64, bpm: 90 }, { beat: 5000, bpm: 170 }] } })],
    ["a loop", song({ ...long, extra: { loop: { enabled: true, start: 4, end: 12 } } })],
    ["a loop with swing and a tempo map", song({ ...long, extra: { swing: 0.7, loop: { enabled: true, start: 2, end: 14 }, tempo: [{ beat: 0, bpm: 120 }, { beat: 40, bpm: 150 }] } })],
  ];
  const windows: [number, number][] = [[0, 1], [3, 4], [10, 11], [11.6, 12.6], [12, 13], [19.5, 20.5], [1000, 1001], [9999.5, 10000.5], [10000, 10001], [10000.25, 10000.75], [2399, 2400]];

  for (const [name, s] of cases) {
    it(`gives the same events as computing from beat 0: ${name}`, () => {
      const c = compileSong(s, installedModules());
      const u = unroll(s);
      for (const [from, to] of windows) expect(songEvents(s, c, from, to, SR, u).filter((e) => e.param !== "bpm"), `${from}..${to}`).toEqual(oldSongEvents(s, c, from, to));
    });
  }

  it("a window far into playback costs about what a window near the start costs (looped, playback time runs on through the loop)", () => {
    const s = song({ blockLength: 16, extra: { loop: { enabled: true, start: 0, end: 16 } } });
    const c = compileSong(s, installedModules());
    const u = unroll(s);
    const time = (from: number) => {
      const t0 = performance.now();
      for (let i = 0; i < 40; i++) songEvents(s, c, from + i, from + i + 1, SR, u);
      return performance.now() - t0;
    };
    time(10); // warm up
    const near = time(10), far = time(100_000);
    expect(far).toBeLessThan(near * 4 + 25);
    // ... where the old way grows with the distance.
    const t0 = performance.now();
    oldSongEvents(s, c, 100_000, 100_001);
    const old = performance.now() - t0;
    expect(old).toBeGreaterThan(near / 40); // sanity: the reference really did the long computation
    expect(songEvents(s, c, 100_000, 100_001, SR, u).filter((e) => e.param !== "bpm")).toEqual(oldSongEvents(s, c, 100_000, 100_001));
  });
});

describe("the floor cap", () => {
  const frames = (ms: number) => Math.round((ms / 1000) * SR);
  it("never exceeds maxAheadMs, however often the player runs dry", () => {
    const clock = { t: 0 };
    const { v, ra } = setup(song(), { now: () => clock.t, floor: { maxMs: 500 } }, 65536); // the ring holds 1.35 s
    Atomics.store(v.flags, FLAG.AHEAD_FRAMES, frames(100));
    ra.step();
    for (let i = 1; i <= 20; i++) {
      Atomics.add(v.flags, FLAG.UNDERRUNS, 1);
      clock.t += 400;
      ra.step();
      expect(Atomics.load(v.flags, FLAG.FLOOR_FRAMES)).toBeLessThanOrEqual(frames(500));
    }
    expect(Atomics.load(v.flags, FLAG.FLOOR_FRAMES)).toBe(frames(500));
    expect(Atomics.load(v.flags, FLAG.EFFECTIVE_FRAMES)).toBe(frames(500));
  });

  it("is still limited by the ring when the cap is higher", () => {
    const clock = { t: 0 };
    const { v, ra } = setup(song(), { now: () => clock.t, floor: { maxMs: 5000 } }, 16384);
    for (let i = 1; i <= 20; i++) {
      Atomics.add(v.flags, FLAG.UNDERRUNS, 1);
      clock.t += 400;
      ra.step();
    }
    expect(Atomics.load(v.flags, FLAG.FLOOR_FRAMES)).toBeLessThanOrEqual(16384 - 512);
  });
});

describe("a song that gains a module type after the start (Add track: Acid)", () => {
  const withAcid = (s: Song) => Song.parse({ ...s, channels: [...s.channels, { id: "acid", name: "Acid", kind: "instrument", instrument: inst("acid") }], patterns: [...s.patterns, { id: "ap", kind: "midi", name: "A", lengthBeats: 4, notes: { acid: [{ id: "a1", pitch: 33, start: 0, duration: 1, velocity: 0.8 }] } }], lanes: [...s.lanes, { id: "L2", blocks: [{ id: "b2", pattern: "ap", start: 0, length: 16 }] }] });
  /** A RenderAhead started with the modules of the starter song only, as the transport starts the Worker. */
  function startWithoutAcid() {
    const v = views(createShared(CAP)), all = installedModules();
    const infos = new Map([...all].filter(([t]) => t !== "acid"));
    const ra = new RenderAhead(v, { song: song(), modules: loadModules(infos.keys()), infos, sampleRate: SR, chunk: 512 });
    return { v, ra, all };
  }
  it("is refused with the compiler's plain error until the module is given, the engine keeps its old song, and then it plays", () => {
    const { v, ra, all } = startWithoutAcid();
    Atomics.store(v.flags, FLAG.AHEAD_FRAMES, 16384);
    ra.step();
    const before = load(v, RING.WRITTEN);
    expect(() => ra.setSong(withAcid(song()), false, 0)).toThrow(/Module acid isn't installed/);
    expect(ra.keys.channels.acid).toBeUndefined(); // nothing of the refused song was taken
    ra.addModules(loadModules(["acid"]), new Map([["acid", all.get("acid")!]]));
    expect(ra.setSong(withAcid(song()), false, 0).rebuild).toBe(true);
    expect(ra.keys.channels.acid?.instrument).toBe("acid/inst");
    Atomics.store(v.flags, FLAG.AHEAD_FRAMES, 32768);
    ra.step();
    expect(load(v, RING.WRITTEN)).toBeGreaterThan(before);
  });
  it("a type that does not exist anywhere is refused the same way, and a later good song still goes through", () => {
    const { ra } = startWithoutAcid();
    const bad = Song.parse({ ...song(), channels: [...song().channels, { id: "x", name: "X", kind: "instrument", instrument: inst("nope") }] });
    expect(() => ra.setSong(bad, false, 0)).toThrow(/Module nope isn't installed/);
    expect(() => ra.setSong(song({ bassCutoff: 800 }), false, 0)).not.toThrow();
  });
});
