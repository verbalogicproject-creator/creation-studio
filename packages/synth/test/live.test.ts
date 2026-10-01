// The live input path (A3d): a played note sounds from a small engine on the audio thread, mixed after the ring's copy.
import { describe, expect, it } from "vitest";
import {
  buildLiveProgram, compileSong, createShared, FLAG, LIVE_NOTE, LiveGuard, LivePlayer, liveSong, playerQuantum, psyPattern, pushLiveNote, RenderAhead, RING, Song, views, writeParam, load, type LiveProgram,
} from "../src/index.ts";
import { installedModules, loadModules, loadSamples } from "../src/node/index.ts";

const SR = 48000, Q = 128;
const node = (id: string, type: string, params: Record<string, number> = {}, data?: unknown) => ({ id, module: { id: type, version: "0.1.0" }, state: { params, ...(data ? { data } : {}) } });
const pad = (name: string) => ({ asset: { id: `kit:psy-starter/${name}`, provider: "creation-studio" }, name });
const kit = ["snare", "clap", "hat-closed", "hat-open", "crash", "ride", "rim", "zap"];

function song(cables = true) {
  const p = psyPattern({ idPrefix: "p", bars: 2 });
  return Song.parse({
    schemaVersion: 1, id: "live", title: "Live", created: "x", updated: "x", tempo: [{ beat: 0, bpm: 145 }],
    channels: [
      { id: "kick", name: "Kick", kind: "instrument", instrument: { nodes: [node("inst", "kick")] } },
      { id: "bass", name: "Bass", kind: "instrument", instrument: { nodes: [node("inst", "psybass", { cutoff: 600, sustain: 1, env_amount: 0 })] }, volDb: -3, mute: true, output: "grp", duckFrom: { channel: "kick", depthDb: 6 },
        inserts: { nodes: [node("eq", "eq3", { low_gain: 3 })] }, sends: [{ bus: "verb", levelDb: -6 }] },
      { id: "drums", name: "Drums", kind: "instrument", instrument: { nodes: [node("inst", "drumkit", {}, { pads: kit.map(pad) })] } },
    ],
    buses: [{ id: "verb", name: "Verb", kind: "return", inserts: { nodes: [node("z", "zita", { wet: 1 })] } }, { id: "grp", name: "Group", kind: "group" }],
    master: { inserts: { nodes: [node("lim", "limiter", { ceiling: -6 })] }, volDb: -2 },
    patterns: [{ id: "roll", kind: "midi", name: "Roll", lengthBeats: 8, notes: { kick: p.kick, bass: p.bass } }],
    lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "roll", start: 0, length: 16 }] }],
    connections: !cables ? [] : [
      { id: "c-own", source: { kind: "note", channel: "bass", ref: "velocity" }, target: { kind: "instrument", channel: "bass", param: "cutoff" }, min: 200, max: 4000 },
      { id: "c-other", source: { kind: "note", channel: "kick", ref: "velocity" }, target: { kind: "instrument", channel: "kick", param: "decay" }, min: 0.1, max: 0.5 },
    ],
  });
}
const infos = installedModules();
const modules = loadModules(infos.keys());
const kitSamples = () => loadSamples(kit.map((n) => `kit:psy-starter/${n}`));

function setup(channel = "bass", binds: { slot: number; key: string; param: string }[] = [], samples = false, cables = true) {
  const v = views(createShared(65536));
  const built = buildLiveProgram(song(cables), channel, infos, modules, { binds, ...(samples ? { samples: kitSamples() } : {}) })!;
  const live = new LivePlayer(v, SR);
  return { v, live, built, arm: () => live.arm(built.live) };
}
/** One quantum of the live engine alone, into a fresh silent buffer. */
function quantum(live: LivePlayer, gain = 1, n = Q): Float32Array[] {
  const out = [new Float32Array(n), new Float32Array(n)];
  live.process(out, n, gain);
  return out;
}
const peak = (x: Float32Array, from = 0, to = x.length) => { let m = 0; for (let k = from; k < to; k++) m = Math.max(m, Math.abs(x[k]!)); return m; };
const quanta = (live: LivePlayer, count: number) => { const l: number[] = []; for (let i = 0; i < count; i++) l.push(...quantum(live)[0]!); return Float32Array.from(l); };

describe("the live program", () => {
  it("is the one channel: no sends, buses, duck, sidechain, master inserts, mute; only its own cables", () => {
    const one = liveSong(song(), "bass")!;
    expect(one.channels.map((c) => c.id)).toEqual(["bass"]);
    expect(one.channels[0]).toMatchObject({ sends: [], mute: false, solo: false });
    expect(one.channels[0]!.duckFrom).toBeUndefined();
    expect(one.channels[0]!.output).toBeUndefined();
    expect(one.channels[0]!.inserts.nodes.map((n) => n.id)).toEqual(["eq"]); // its own insert stays
    expect(one.buses).toEqual([]);
    expect(one.master.inserts.nodes).toEqual([]);
    expect(one.master.volDb).toBe(-2); // the master fader level stays
    expect(one.connections.map((c) => c.id)).toEqual(["c-own"]);
    expect(one.patterns).toEqual([]);
    expect(liveSong(song(), "nope")).toBeUndefined();
  });
  it("compiles to the instrument, its insert and its strip: no send, no zita, no limiter", () => {
    const c = compileSong(liveSong(song(), "bass")!, infos);
    expect(c.types.sort()).toEqual(["eq3", "psybass"]);
    expect(c.program.units.filter((u) => u.kind === "strip").map((u) => u.key)).toEqual(["bass/strip", "master/strip"]);
  });
  it("the arm message carries only the types it needs, the instrument key, this channel's binds and the tempo", () => {
    const { built } = setup("bass", [{ slot: 3, key: "bass/inst", param: "cutoff" }, { slot: 4, key: "kick/inst", param: "decay" }]);
    expect(Object.keys(built.live.modules).sort()).toEqual(["eq3", "psybass"]);
    expect(built.live.instrument).toBe("bass/inst");
    expect(built.live.binds).toEqual([{ slot: 3, key: "bass/inst", param: "cutoff" }]);
    expect(built.live.events).toEqual([{ key: "bass/inst", param: "bpm", value: 145 }]);
  });
});

describe("a live note", () => {
  it("is in the output within the quantum after it was queued: the first frame of that quantum is the note's first frame", () => {
    const { v, live, arm } = setup();
    arm();
    expect(peak(quantum(live)[0]!)).toBe(0); // an armed engine with no note is silent
    expect(pushLiveNote(v, LIVE_NOTE.ON, 33, 110)).toBe(true);
    const out = quantum(live);
    expect(peak(out[0]!, 0, Q)).toBeGreaterThan(0.001);
    const first = out[0]!.findIndex((x) => Math.abs(x) > 1e-4);
    expect(first).toBeGreaterThanOrEqual(0);
    expect(first).toBeLessThan(Q); // the latency of the engine itself is below one quantum (about 2.7 ms)
    expect(Atomics.load(v.flags, FLAG.LIVE_QUANTA)).toBe(2);
  });
  it("note-off releases it: the sound dies away, while a held note keeps sounding", () => {
    const hold = setup(), off = setup();
    hold.arm(); off.arm();
    pushLiveNote(hold.v, LIVE_NOTE.ON, 33, 110); pushLiveNote(off.v, LIVE_NOTE.ON, 33, 110);
    quanta(hold.live, 40); quanta(off.live, 40);
    pushLiveNote(off.v, LIVE_NOTE.OFF, 33);
    const held = quanta(hold.live, 200), released = quanta(off.live, 200);
    expect(peak(held, 16000)).toBeGreaterThan(0.01);
    expect(peak(released, 16000)).toBeLessThan(1e-4);
    expect(peak(released, 0, 128)).toBeGreaterThan(0.001); // it did sound until the off
  });
  it("an accented live note is sent at full velocity with the accent flag (louder than velocity 40)", () => {
    const a = setup(), b = setup();
    a.arm(); b.arm();
    pushLiveNote(a.v, LIVE_NOTE.ON, 33, 40, 1); pushLiveNote(b.v, LIVE_NOTE.ON, 33, 40, 0);
    expect(peak(quanta(a.live, 30))).toBeGreaterThan(1.5 * peak(quanta(b.live, 30)));
  });
  it("the master gain scales the live sound (the page's master fader)", () => {
    const a = setup(), b = setup();
    a.arm(); b.arm();
    pushLiveNote(a.v, LIVE_NOTE.ON, 33, 110); pushLiveNote(b.v, LIVE_NOTE.ON, 33, 110);
    quantum(a.live); quantum(b.live);
    const full = peak(quantum(a.live, 1)[0]!), half = peak(quantum(b.live, 0.5)[0]!);
    expect(half / full).toBeCloseTo(0.5, 2);
  });
  it("a note on the queue is applied once (the queue is drained) and the queue accepts a burst", () => {
    const { v, live, arm } = setup();
    arm();
    for (let i = 0; i < 200; i++) expect(pushLiveNote(v, LIVE_NOTE.ON, 30 + (i % 4), 100)).toBe(true);
    quantum(live);
    expect(Atomics.load(v.live, 1)).toBe(Atomics.load(v.live, 0));
    expect(live.core!.stats.events).toBeGreaterThan(190);
  });
});

describe("knobs", () => {
  it("the armed channel's bound slot moves the live sound (a knob move is heard on played notes)", () => {
    const { v, live, arm } = setup("bass", [{ slot: 7, key: "bass/inst", param: "cutoff" }], false, false);
    arm();
    pushLiveNote(v, LIVE_NOTE.ON, 33, 100);
    const bright = (x: Float32Array) => { let d = 0, e = 0; for (let k = 1; k < x.length; k++) { d += (x[k]! - x[k - 1]!) ** 2; e += x[k]! ** 2; } return Math.sqrt(d / e); };
    const before = quanta(live, 60);
    expect(live.core!.readParam("bass/inst", "cutoff")).toBe(600);
    writeParam(v, 7, 7000);
    quanta(live, 10); // the move is taken at the next quantum, and the filter's own smoothing finishes
    const after = quanta(live, 60);
    expect(live.core!.readParam("bass/inst", "cutoff", 0)).toBeCloseTo(7000, 0);
    expect(bright(after)).toBeGreaterThan(1.5 * bright(before));
  });
  it("a slot that moved before arming holds its value from the start; one that did not follows the song", () => {
    const b = setup("bass", [{ slot: 7, key: "bass/inst", param: "cutoff" }, { slot: 8, key: "bass/inst", param: "reso" }]);
    writeParam(b.v, 7, 2500);
    b.arm();
    quantum(b.live);
    expect(b.live.core!.readParam("bass/inst", "cutoff")).toBe(2500);
    expect(b.live.core!.readParam("bass/inst", "reso")).toBeCloseTo(0.35, 2); // the module default: the song did not set it
  });
  it("new song values (a values-only edit) reach the running engine", () => {
    const { v, live, arm } = setup();
    arm();
    live.values([{ key: "bass/inst", param: "cutoff", value: 1234 }]);
    quantum(live);
    expect(live.core!.readParam("bass/inst", "cutoff")).toBe(1234);
    void v;
  });
});

describe("the ring is untouched", () => {
  it("arming and playing live notes leaves the render-ahead ring bit-identical, and the live sound is exactly added on top", () => {
    const make = () => {
      const v = views(createShared(65536));
      const ra = new RenderAhead(v, { song: song(), modules, infos, sampleRate: SR, chunk: 512 });
      Atomics.store(v.flags, FLAG.AHEAD_FRAMES, 16384);
      Atomics.store(v.flags, FLAG.PLAYING, 1);
      ra.step();
      return { v, ra };
    };
    const a = make(), b = make();
    const live = new LivePlayer(b.v, SR);
    live.arm(buildLiveProgram(song(), "bass", infos, modules)!.live);
    const solo = new LivePlayer(views(createShared(65536)), SR);
    solo.arm(buildLiveProgram(song(), "bass", infos, modules)!.live);
    const stA = { fade: 0, lastPanic: 0 }, stB = { fade: 0, lastPanic: 0 };
    pushLiveNote(b.v, LIVE_NOTE.ON, 33, 100);
    pushLiveNote(solo["v"], LIVE_NOTE.ON, 33, 100);
    for (let i = 0; i < 120; i++) {
      const oa = [new Float32Array(Q), new Float32Array(Q)], ob = [new Float32Array(Q), new Float32Array(Q)];
      playerQuantum(a.v, oa, Q, stA);
      playerQuantum(b.v, ob, Q, stB);
      live.process(ob, Q, b.v.master[0]!);
      const only = quantum(solo);
      for (let k = 0; k < Q; k++) expect(ob[0]![k]).toBeCloseTo(oa[0]![k]! + only[0]![k]!, 6);
    }
    expect(Buffer.from(a.v.data.buffer, 0, a.v.data.byteLength).equals(Buffer.from(b.v.data.buffer, 0, b.v.data.byteLength))).toBe(true);
    expect(load(a.v, RING.READ)).toBe(load(b.v, RING.READ));
  });
  it("the live engine plays while the transport is stopped (the ring's early returns do not skip it)", () => {
    const v = views(createShared(65536));
    const live = new LivePlayer(v, SR);
    live.arm(buildLiveProgram(song(), "bass", infos, modules)!.live);
    pushLiveNote(v, LIVE_NOTE.ON, 33, 100);
    const out = [new Float32Array(Q), new Float32Array(Q)];
    playerQuantum(v, out, Q, { fade: 0, lastPanic: 0 }); // not playing: silence
    expect(peak(out[0]!)).toBe(0);
    live.process(out, Q, 1);
    expect(peak(out[0]!)).toBeGreaterThan(0.001);
  });
});

describe("disarm", () => {
  it("fades out over 5 ms, then frees the engine and leaves the output alone", () => {
    const { v, live, arm } = setup();
    arm();
    pushLiveNote(v, LIVE_NOTE.ON, 33, 110);
    quanta(live, 20);
    expect(Atomics.load(v.flags, FLAG.LIVE_STATE)).toBe(1);
    live.disarm();
    expect(live.armed).toBe(false);
    expect(Atomics.load(v.flags, FLAG.LIVE_STATE)).toBe(0);
    const tail = quanta(live, 4);
    const F = Math.round(0.005 * SR);
    expect(peak(tail, 0, 40)).toBeGreaterThan(0.001); // still sounding at the start of the fade
    expect(peak(tail, F + 4)).toBe(0); // silent after 5 ms
    expect(live.core).toBeUndefined(); // freed
    const out = [new Float32Array(Q).fill(0.25), new Float32Array(Q).fill(0.25)];
    live.process(out, Q, 1);
    expect(out[0]!.every((x) => x === 0.25)).toBe(true);
    live.disarm(); // a second disarm is harmless
  });
  it("re-arming replaces the engine", () => {
    const { v, live, built } = setup();
    live.arm(built.live);
    const first = live.core;
    live.arm(built.live);
    expect(live.core).not.toBe(first);
    expect(live.armed).toBe(true);
    void v;
  });
});

describe("the guard", () => {
  it("does not trip on quanta inside the budget, nor on the odd slow one", () => {
    const g = new LiveGuard({ budget: 0.6, window: 100, maxOverruns: 8 });
    for (let i = 0; i < 1000; i++) expect(g.record(i % 20 === 0 ? 2.5 : 0.8, 2.667)).toBe(false); // 5 % of the quanta run over, 0.8 ms of 2.667 otherwise
    expect(g.overruns).toBeLessThan(8);
  });
  it("trips when 8 of the last 100 quanta ran over the budget", () => {
    const g = new LiveGuard({ budget: 0.6, window: 100, maxOverruns: 8 });
    let tripped = -1;
    for (let i = 0; i < 100 && tripped < 0; i++) if (g.record(i % 8 === 0 ? 2.5 : 0.5, 2.667)) tripped = i;
    expect(tripped).toBeGreaterThan(0);
    expect(g.overruns).toBe(8);
  });
  it("a late quantum (a gap of more than one and a half quanta) counts, and old overruns age out of the window", () => {
    const g = new LiveGuard({ window: 10, maxOverruns: 3 });
    expect(g.late(Q, Q)).toBe(false);
    expect(g.late(4 * Q, Q)).toBe(false);
    expect(g.late(4 * Q, Q)).toBe(false);
    for (let i = 0; i < 10; i++) g.late(Q, Q); // the three overruns leave the window
    expect(g.overruns).toBe(0);
    expect(g.late(4 * Q, Q) || g.late(4 * Q, Q) || g.late(4 * Q, Q)).toBe(true);
  });
  it("the player disarms by itself when its clock says the live engine is too slow: fade, flags, notification", () => {
    const v = views(createShared(65536));
    let now = 0, msg = "";
    const live = new LivePlayer(v, SR, { now: () => now, onDisarm: (r) => { msg = r; } });
    live.arm(buildLiveProgram(song(), "bass", infos, modules)!.live);
    pushLiveNote(v, LIVE_NOTE.ON, 33, 100);
    const lengthMs = (Q / SR) * 1000;
    // a clock that advances 90 % of a quantum during every process call: always over the 60 % budget
    const slow = { ...live } as unknown as LivePlayer;
    void slow;
    let calls = 0;
    const timed = new LivePlayer(v, SR, { now: () => (calls++ % 2 === 0 ? now : (now += 0.9 * lengthMs)), onDisarm: (r) => { msg = r; } });
    timed.arm(buildLiveProgram(song(), "bass", infos, modules)!.live);
    let quantaRun = 0;
    while (timed.armed && quantaRun < 200) { quantum(timed); quantaRun++; }
    expect(timed.armed).toBe(false);
    expect(quantaRun).toBe(8); // maxOverruns of consecutive overruns
    expect(Atomics.load(v.flags, FLAG.LIVE_DISARMS)).toBe(1);
    expect(Atomics.load(v.flags, FLAG.LIVE_STATE)).toBe(0);
    expect(Atomics.load(v.flags, FLAG.LIVE_OVERRUNS)).toBe(8);
    expect(msg).toMatch(/deadline/);
    quanta(timed, 4); // the fade runs out and the engine is freed
    expect(timed.core).toBeUndefined();
  });
  it("the player counts late quanta through absFrame, even with no clock", () => {
    const v = views(createShared(65536));
    const live = new LivePlayer(v, SR, { guard: { maxOverruns: 3, window: 10 } });
    live.arm(buildLiveProgram(song(), "bass", infos, modules)!.live);
    const out = () => [new Float32Array(Q), new Float32Array(Q)];
    let abs = 0;
    for (let i = 0; i < 20; i++, abs += Q) live.process(out(), Q, 1, abs);
    expect(live.armed).toBe(true);
    for (let i = 0; i < 3; i++) { abs += 5 * Q; live.process(out(), Q, 1, abs); }
    expect(live.armed).toBe(false);
  });
});

describe("native instruments (the Drum Kit) in the live engine", () => {
  it("a pad tap is in the output within the quantum, and the pad's parameters (a bound slot) apply", () => {
    const { v, live, arm } = setup("drums", [{ slot: 2, key: "drums/inst", param: "pad1/level" }], true);
    arm();
    expect(peak(quantum(live)[0]!)).toBe(0);
    pushLiveNote(v, LIVE_NOTE.ON, 36, 120); // pad 1: the snare
    const loud = quanta(live, 20);
    expect(peak(loud, 0, Q)).toBeGreaterThan(0.01);
    expect(loud.findIndex((x) => Math.abs(x) > 1e-4)).toBeLessThan(Q);
    pushLiveNote(v, LIVE_NOTE.ALL_OFF); quanta(live, 40);
    writeParam(v, 2, -30);
    quantum(live); quantum(live);
    pushLiveNote(v, LIVE_NOTE.ON, 36, 120);
    const quiet = quanta(live, 20);
    expect(peak(quiet)).toBeLessThan(0.2 * peak(loud));
  });
});

describe("the audition voice", () => {
  it("plays one note of a temporary instrument beside the armed channel, then frees itself", () => {
    const { v, live, arm } = setup();
    arm();
    const t = buildLiveProgram(song(), "bass", infos, modules)!.live;
    live.startAudition({ ...t, note: 33, velocity: 110, ms: 200 });
    expect(live.auditioning).toBe(true);
    const sound = quanta(live, 50);
    expect(peak(sound, 0, 2000)).toBeGreaterThan(0.001);
    expect(peak(sound.subarray(Math.round(0.4 * SR)))).toBeLessThan(peak(sound, 0, 2000)); // released after 200 ms
    quanta(live, Math.ceil((3 * SR) / Q));
    expect(live.auditioning).toBe(false);
    expect(live.armed).toBe(true); // the armed channel was not touched
    void v;
  });
  it("works with nothing armed", () => {
    const v = views(createShared(65536));
    const live = new LivePlayer(v, SR);
    const t = buildLiveProgram(song(), "bass", infos, modules)!.live;
    live.startAudition({ ...t, note: 33, velocity: 100, ms: 100 });
    expect(peak(quanta(live, 20))).toBeGreaterThan(0.001);
    expect(live.armed).toBe(false);
  });
});

export type { LiveProgram };
