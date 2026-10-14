// The modulators (task A8-mod): an LFO, an envelope follower and a random source as sources of the patch bay. Each gives a
// value per engine block; the cables carry it to their targets. Everything is a function of the song's position, so any chunk
// size and any seek gives the same values.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { compileSong, EngineCore, Modulator, psyPattern, Song, songEvents, structureKey, valueChanges, type EngineEvent } from "../src/index.ts";
import { installedModules, loadModules } from "../src/node/index.ts";

const SR = 48000, BLOCK = 128;
const node = (id: string, type: string, params: Record<string, number> = {}, data: Record<string, unknown> = {}) => ({ id, module: { id: type, version: "0.1.0" }, state: { params, data } });
const cable = (id: string, source: unknown, target: unknown, over: Record<string, unknown> = {}) => ({ id, source, target, min: 0, max: 1, ...over });
const fromMod = (ref: string) => ({ kind: "modulator", channel: "bass", ref });
const toCutoff = { kind: "instrument", channel: "bass", param: "cutoff" };
const toPan = { kind: "strip", owner: "bass", param: "pan" };

/** One bass (`notes`: start beat, velocity) with `mods` in its instrument patch after the instrument. */
function song(mods: ReturnType<typeof node>[], connections: unknown[] = [], notes: [number, number][] = [[0, 1]], over: Record<string, unknown> = {}) {
  return Song.parse({
    schemaVersion: 1, id: "m", title: "M", created: "x", updated: "x", tempo: [{ beat: 0, bpm: 120 }],
    channels: [{ id: "bass", name: "Bass", kind: "instrument", instrument: { nodes: [node("inst", "psybass", { cutoff: 400, reso: 0.3, env_amount: 0, sustain: 1 }), ...mods] } }],
    patterns: [{ id: "p", kind: "midi", name: "P", lengthBeats: 8, notes: { bass: notes.map(([start, velocity], i) => ({ id: `n${i}`, pitch: 45, start, duration: 1, velocity })) } }],
    lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "p", start: 0, length: 8 }] }],
    connections, ...over,
  });
}

/** The 2-bar psy song with kick (into a muted bus) and bass; `mods` and `connections` go to the bass. */
function psy(mods: unknown[] = [], connections: unknown[] = [], over: Record<string, unknown> = {}) {
  const p = psyPattern({ idPrefix: "p", bars: 2 });
  return Song.parse({
    schemaVersion: 1, id: "psy", title: "Psy", created: "x", updated: "x", tempo: [{ beat: 0, bpm: 145 }],
    channels: [
      { id: "kick", name: "Kick", kind: "instrument", instrument: { nodes: [node("inst", "kick")] }, output: "kb" },
      { id: "bass", name: "Bass", kind: "instrument", instrument: { nodes: [node("inst", "psybass", { cutoff: 500, sustain: 1, env_amount: 0 }), ...mods] } },
    ],
    buses: [{ id: "kb", name: "Kick bus", kind: "group", mute: true }],
    patterns: [{ id: "roll", kind: "midi", name: "Roll", lengthBeats: 8, notes: { kick: p.kick, bass: p.bass } }],
    lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "roll", start: 0, length: 8 }] }],
    connections, ...over,
  });
}

function engine(s: Song) {
  const compiled = compileSong(s, installedModules());
  const core = new EngineCore({ ...compiled.program, modules: loadModules(compiled.types) }, SR);
  return { core, compiled };
}

/** Render block by block from frame 0 and read meter `key`'s `value` after each block: the value as of that block's first frame. */
function series(s: Song, key: string, blocks: number, opts: { events?: EngineEvent[]; beats?: number } = {}): number[] {
  const { core, compiled } = engine(s);
  core.push(songEvents(s, compiled, 0, opts.beats ?? (blocks * BLOCK / SR * s.tempo[0]!.bpm) / 60 + 1, SR));
  if (opts.events) core.push(opts.events);
  const out = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
  const v: number[] = [];
  for (let k = 0; k < blocks; k++) { core.render(k * BLOCK, BLOCK, out); v.push(core.readParam(key, "value")!); }
  return v;
}

function render(s: Song, seconds: number, chunk = 512) {
  const { core, compiled } = engine(s);
  const frames = Math.round(seconds * SR);
  core.push(songEvents(s, compiled, 0, (seconds * s.tempo[0]!.bpm) / 60 + 1, SR));
  const out = [new Float32Array(frames), new Float32Array(frames)];
  for (let at = 0; at < frames; at += chunk) core.render(at, Math.min(chunk, frames - at), out, at);
  return { out, core, compiled };
}
const hash = (a: Float32Array[]) => createHash("sha256").update(Buffer.from(a[0]!.buffer, a[0]!.byteOffset, a[0]!.byteLength)).update(Buffer.from(a[1]!.buffer, a[1]!.byteOffset, a[1]!.byteLength)).digest("hex").slice(0, 16);
const goldenFile = path.join(path.dirname(fileURLToPath(import.meta.url)), "goldens.json");
function golden(name: string, h: string) {
  const g = fs.existsSync(goldenFile) ? JSON.parse(fs.readFileSync(goldenFile, "utf8")) : {};
  if (process.env.UPDATE_GOLDENS || !g[name]) { g[name] = h; fs.writeFileSync(goldenFile, JSON.stringify(g, null, 2) + "\n"); }
  expect(h).toBe(g[name]);
}
const at = (k: number) => (k * BLOCK) / SR;

describe("LFO shapes", () => {
  const closed = [
    (t: number) => 0.5 - 0.5 * Math.cos(2 * Math.PI * t),
    (t: number) => 1 - Math.abs(2 * (t % 1) - 1),
    (t: number) => t % 1,
    (t: number) => 1 - (t % 1),
    (t: number) => ((t % 1) < 0.5 ? 1 : 0),
  ];
  for (const [shape, f] of closed.entries()) {
    it(`shape ${shape} at 1 Hz, sampled at block edges, matches the closed form`, () => {
      const v = series(song([node("lfo1", "lfo", { shape, rate_hz: 1 })]), "bass/lfo1", 600);
      for (let k = 0; k < v.length; k++) expect(Math.abs(v[k]! - f(at(k))), `block ${k}`).toBeLessThan(1e-3);
    });
  }
  it("a phase offset shifts the cycle", () => {
    const v = series(song([node("lfo1", "lfo", { shape: 2, rate_hz: 1, phase: 0.25 })]), "bass/lfo1", 100);
    for (let k = 0; k < v.length; k++) expect(Math.abs(v[k]! - ((at(k) + 0.25) % 1))).toBeLessThan(1e-3);
  });
  it("a modulator placed before the instrument in the patch does not become the instrument", () => {
    const s = song([]);
    const first = Song.parse({ ...s, channels: [{ ...s.channels[0]!, instrument: { nodes: [node("lfo1", "lfo"), ...s.channels[0]!.instrument!.nodes] } }] });
    const c = compileSong(first, installedModules());
    expect(c.channels.bass!.instrument).toBe("bass/inst");
    expect(c.program.units.filter((u) => u.kind === "instrument")).toHaveLength(1);
    expect(c.program.bay!.modulators!.map((m) => m.key)).toEqual(["bass/lfo1"]);
    expect(c.types).not.toContain("lfo");
  });
});

describe("LFO sync", () => {
  it("1/8 at 145 BPM completes a cycle in 206.9 ms (measured from the output)", () => {
    const s = song([node("lfo1", "lfo", { shape: 0, sync: 3 })]);
    const v = series(s, "bass/lfo1", 1000, {});
    const s145 = Song.parse({ ...s, tempo: [{ beat: 0, bpm: 145 }] });
    const w = series(s145, "bass/lfo1", 1000);
    // upward crossings of 0.5, interpolated between blocks
    const crossings: number[] = [];
    for (let k = 1; k < w.length; k++) if (w[k - 1]! < 0.5 && w[k]! >= 0.5) crossings.push(at(k - 1) + ((0.5 - w[k - 1]!) / (w[k]! - w[k - 1]!)) * (BLOCK / SR));
    expect(crossings.length).toBeGreaterThan(10);
    const period = (crossings.at(-1)! - crossings[0]!) / (crossings.length - 1);
    expect(period * 1000).toBeGreaterThan(206.9 - 0.5);
    expect(period * 1000).toBeLessThan(206.9 + 0.5);
    // at 120 BPM the same note value is 250 ms
    const c2: number[] = [];
    for (let k = 1; k < v.length; k++) if (v[k - 1]! < 0.5 && v[k]! >= 0.5) c2.push(at(k));
    expect(((c2.at(-1)! - c2[0]!) / (c2.length - 1)) * 1000).toBeCloseTo(250, 0);
  });
  it("follows a tempo change (phase counts beats)", () => {
    const s = song([node("lfo1", "lfo", { shape: 0, sync: 1 })], [], [[0, 1]], { tempo: [{ beat: 0, bpm: 120 }, { beat: 4, bpm: 60 }] });
    const v = series(s, "bass/lfo1", 1200, { beats: 12 });
    // beat(t): 120 bpm for 2 s (4 beats), then 60 bpm; value = 0.5 - 0.5 cos(2 pi beat)
    const beatAt = (t: number) => (t <= 2 ? t * 2 : 4 + (t - 2));
    for (let k = 0; k < v.length; k += 7) expect(Math.abs(v[k]! - (0.5 - 0.5 * Math.cos(2 * Math.PI * beatAt(at(k)))))).toBeLessThan(1e-3);
  });
});

describe("retrigger and position", () => {
  it("retrig restarts the cycle on each note-on; free-running ignores notes", () => {
    const note = 1; // beat 1 = 0.5 s = frame 24000
    const k0 = Math.ceil(24000 / BLOCK);
    const rt = series(song([node("lfo1", "lfo", { shape: 2, rate_hz: 1, retrig: 1 })], [], [[note, 1]]), "bass/lfo1", 400);
    const free = series(song([node("lfo1", "lfo", { shape: 2, rate_hz: 1 })], [], [[note, 1]]), "bass/lfo1", 400);
    expect(rt[k0 - 2]).toBeCloseTo(at(k0 - 2), 3); // before the note it runs from the song start
    expect(rt[k0]).toBeCloseTo((k0 * BLOCK - 24000) / SR, 3); // and starts again from the note's frame
    expect(rt[k0]).toBeLessThan(0.01);
    expect(free[k0]).toBeCloseTo(at(k0), 3);
  });
  it("a second note restarts it again (notes at beats 1 and 2)", () => {
    const v = series(song([node("lfo1", "lfo", { shape: 2, rate_hz: 0.5, retrig: 1 })], [], [[1, 1], [2, 1]]), "bass/lfo1", 500);
    const k = 376; // note 2 at 1.0 s is the first frame of block 375: the block after it reads the restarted cycle
    expect(v[k - 1]!).toBeGreaterThan(0.2); // 0.5 s into a 2 s cycle: 0.25
    expect(v[k]!).toBeLessThan(0.01);
  });
  it("free-running is a function of song position: a fresh engine at beat 8 gives the value of playing to beat 8", () => {
    for (const mod of [node("lfo1", "lfo", { shape: 1, rate_hz: 1.3 }), node("lfo1", "lfo", { shape: 0, sync: 4 }), node("lfo1", "random", { rate_hz: 3, smooth_ms: 40 })]) {
      const s = song([mod], [], [[0, 1]], { tempo: [{ beat: 0, bpm: 120 }] });
      const frame = Math.round(4 * SR); // beat 8 at 120 BPM
      const played = series(s, "bass/lfo1", frame / BLOCK + 1)[frame / BLOCK]!;
      const { core } = engine(s);
      core.render(frame, BLOCK, [new Float32Array(BLOCK), new Float32Array(BLOCK)]);
      expect(core.readParam("bass/lfo1", "value"), mod.module.id).toBeCloseTo(played, 9);
    }
  });
  it("a loop folds a synced LFO back to the song position: a 1-beat loop repeats the cycle", () => {
    const s = song([node("lfo1", "lfo", { shape: 2, sync: 2 })], [], [[0, 1]], { loop: { enabled: true, start: 0, end: 4 } });
    const v = series(s, "bass/lfo1", 1600, { beats: 8 });
    // saw over a dotted quarter (1.5 beats): at beat 8 of playback (loop length 4) the song position is 0 again
    const k = Math.round((8 * 0.5 * SR) / BLOCK); // beat 8 = 4 s, loop wraps at beat 4 = 2 s and again at 4 s
    expect(v[k]!).toBeLessThan(0.02);
    expect(v[k - 1]!).toBeGreaterThan(0.2);
  });
});

const f32hash = (v: number[]) => createHash("sha256").update(Buffer.from(new Float64Array(v).buffer)).digest("hex").slice(0, 16);
const meter78 = [{ beat: 0, numerator: 4, denominator: 4 }, { beat: 8, numerator: 7, denominator: 8 }];

describe("LFO bar sync", () => {
  const lfo = (sync: number, over: Record<string, number> = {}) => node("lfo1", "lfo", { shape: 2, sync, ...over }); // saw up: the value is the phase
  it("anchor 0 is bit-identical to before the bar divisions existed (a fixture rendered on the previous engine)", () => {
    const mk = (params: Record<string, number>, over: Record<string, unknown> = {}) => series(song([node("lfo1", "lfo", params)], [], [[0, 1]], over), "bass/lfo1", 1200, { beats: 14 });
    const all = [
      ...mk({ shape: 0, sync: 1 }), ...mk({ shape: 2, sync: 8, phase: 0.3 }, { tempo: [{ beat: 0, bpm: 120 }, { beat: 3, bpm: 77 }] }),
      ...mk({ shape: 1, sync: 3 }, { meter: meter78 }), ...mk({ shape: 2, sync: 2 }, { loop: { enabled: true, start: 0, end: 4 } }),
      ...mk({ shape: 0, sync: 4, retrig: 1 }), ...mk({ shape: 0, rate_hz: 2.5 }),
    ];
    golden("modulators-anchor0-fixture", f32hash(all));
  });
  it("a 1-bar LFO starts its cycle on every bar line at 145 BPM in 4/4", () => {
    const s = song([lfo(11)], [], [[0, 1]], { tempo: [{ beat: 0, bpm: 145 }] });
    const m = new Modulator({ key: "c/l", type: "lfo", seed: 1, params: { shape: 2, sync: 11 } }, 1);
    const clock = (beat: number) => ({ seconds: (beat * 60) / 145, beat, pos: beat, bpm: 145, bars: beat / 4, barsPlay: beat / 4, barIndex: Math.floor(beat / 4 + 1e-9), inBar: beat % 4 });
    for (const bar of [0, 1, 2, 7, 33]) expect(m.tick(clock(bar * 4), 0)).toBeLessThan(1e-9);
    expect(m.tick(clock(6), 0)).toBeCloseTo(0.5, 9);
    // through the engine: the value just after a bar line is small, just before it close to 1
    const v = series(s, "bass/lfo1", 2000, { beats: 16 });
    const frameOfBar = (b: number) => ((b * 4 * 60) / 145) * SR;
    for (const b of [1, 2, 3]) {
      const k = Math.ceil(frameOfBar(b) / BLOCK);
      expect(v[k]!).toBeLessThan((BLOCK / SR) * (145 / 60) / 4 * 1.01);
      expect(v[k - 1]!).toBeGreaterThan(0.99);
    }
  });
  it("2, 4 and 8 bars complete one cycle over that many bars", () => {
    for (const [sync, n] of [[12, 2], [13, 4], [14, 8]] as const) {
      const v = series(song([lfo(sync)], [], [[0, 1]], { tempo: [{ beat: 0, bpm: 240 }] }), "bass/lfo1", 3200, { beats: 40 });
      const k = Math.round(((n * 4 * 60) / 240 * SR) / BLOCK); // n bars at 240 BPM
      expect(v[k]!).toBeLessThan(0.02);
      expect(v[k - 2]!).toBeGreaterThan(0.95);
      expect(v[Math.round(k / 2)]!).toBeCloseTo(0.5, 1);
    }
  });
  it("a 7/8 bar is 3.5 beats, and a tempo change mid-song moves the cycle with the beats", () => {
    const s = song([lfo(11)], [], [[0, 1]], { meter: [{ beat: 0, numerator: 7, denominator: 8 }], tempo: [{ beat: 0, bpm: 120 }, { beat: 7, bpm: 60 }] });
    const v = series(s, "bass/lfo1", 1500, { beats: 20 });
    // 120 BPM for 7 beats (3.5 s), then 60 BPM: bar lines at beats 3.5, 7, 10.5 = 1.75 s, 3.5 s, 5.0 s... beat(t) after 3.5 s is 7 + (t - 3.5)
    const beatAt = (t: number) => (t <= 3.5 ? t * 2 : 7 + (t - 3.5));
    for (let k = 0; k < v.length; k += 5) { const b = beatAt(at(k)) / 3.5; expect(Math.abs(v[k]! - (b - Math.floor(b)))).toBeLessThan(1e-3); }
    // a meter change: bars of 4/4 up to beat 8, then 7/8
    const m = Song.parse({ ...s, meter: meter78, tempo: [{ beat: 0, bpm: 120 }] });
    const w = series(m, "bass/lfo1", 2500, { beats: 30 });
    const frame = (beat: number) => Math.ceil(((beat * 0.5) * SR) / BLOCK);
    expect(w[frame(8)]!).toBeLessThan(0.02); // the 7/8 point starts a bar
    expect(w[frame(8 + 3.5)]!).toBeLessThan(0.02);
    expect(w[frame(8 + 3.5) - 1]!).toBeGreaterThan(0.95);
  });
  it("a seek or a loop lands on the phase continuous play had", () => {
    const s = song([lfo(12)], [], [[0, 1]], { tempo: [{ beat: 0, bpm: 200 }] });
    const played = series(s, "bass/lfo1", 3000, { beats: 40 });
    for (const k of [777, 1500, 2999]) {
      const { core } = engine(s);
      const out = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
      core.render(k * BLOCK, BLOCK, out); // a fresh engine started at block k
      expect(core.readParam("bass/lfo1", "value"), `block ${k}`).toBeCloseTo(played[k]!, 9);
    }
    // looping 4 beats of 4/4 with a 2-bar LFO: after a wrap the song position, not the playback position, sets the phase
    const l = song([lfo(12)], [], [[0, 1]], { tempo: [{ beat: 0, bpm: 120 }], loop: { enabled: true, start: 0, end: 4 } });
    const v = series(l, "bass/lfo1", 1000, { beats: 12 });
    const k = Math.round((4 * 0.5 * SR) / BLOCK); // playback beat 4 is song beat 0 again
    expect(v[k]!).toBeLessThan(0.02);
    expect(v[k - 1]!).toBeGreaterThan(0.45);
    expect(v[k - 1]!).toBeLessThan(0.55);
  });
  it("anchor 1 restarts a note value on each bar line; anchor 0 does not when the bar is not a whole number of cycles", () => {
    const params = { shape: 2, sync: 2 }; // dotted quarter: 1.5 beats, 4 beats a bar
    const run = (anchor: number) => series(song([node("lfo1", "lfo", { ...params, anchor })], [], [[0, 1]], { tempo: [{ beat: 0, bpm: 120 }] }), "bass/lfo1", 1600, { beats: 10 });
    const free = run(0), anch = run(1);
    const k = (beat: number) => Math.ceil((beat * 0.5 * SR) / BLOCK);
    expect(free[k(4)]!).toBeGreaterThan(0.2); // 4 / 1.5 = 2.67 cycles in: not at zero
    expect(anch[k(4)]!).toBeLessThan(0.02);
    expect(anch[k(8)]!).toBeLessThan(0.02);
    expect(anch[k(4) - 1]!).toBeGreaterThan(0.2);
    expect(anch[k(1.5)]!).toBeLessThan(0.02); // within a bar it is the same cycle as before
    expect(anch[k(1.5) - 1]!).toBeGreaterThan(0.95);
    // anchor 1 where bars are whole cycles changes nothing
    const q = (anchor: number) => series(song([node("lfo1", "lfo", { shape: 0, sync: 1, anchor })]), "bass/lfo1", 600, { beats: 8 });
    expect(q(1)).toEqual(q(0));
  });
  it("a rate edit never jumps with a bar division or the anchor on", () => {
    for (const params of [{ shape: 0, sync: 12 }, { shape: 0, sync: 2, anchor: 1 }]) {
      const s = song([node("lfo1", "lfo", params)], [], [[0, 1]], { tempo: [{ beat: 0, bpm: 240 }] });
      const edit = Math.round(1.1 * SR);
      const v = series(s, "bass/lfo1", 750, { events: [{ frame: edit, key: "bass/lfo1", param: "sync", value: 11 }] });
      const k0 = Math.ceil(edit / BLOCK);
      // 1 bar at 240 BPM is 1 s; the steepest sine step is pi * (cycles per second) * (BLOCK / SR), the old speed's or the new one's
      const fast = params.anchor ? 1 / 0.375 : 1, step = Math.PI * fast * (BLOCK / SR) * 1.001;
      const from = params.anchor ? k0 - 2 : 1, to = params.anchor ? k0 + 2 : v.length - 1;
      for (let k = from; k <= to; k++) expect(Math.abs(v[k]! - v[k - 1]!), `block ${k}`).toBeLessThanOrEqual(step);
    }
  });
});

describe("sample and hold and random", () => {
  it("S&H holds its value between steps and steps once per cycle", () => {
    const v = series(song([node("lfo1", "lfo", { shape: 5, rate_hz: 4 })]), "bass/lfo1", 375); // 1 s
    let steps = 0;
    for (let k = 1; k < v.length; k++) if (v[k] !== v[k - 1]) steps++;
    expect(steps).toBeGreaterThanOrEqual(3);
    expect(steps).toBeLessThanOrEqual(4);
    for (const x of v) { expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThanOrEqual(1); }
  });
  it("smooth_ms glides a square's edges without changing its levels", () => {
    const hard = series(song([node("lfo1", "lfo", { shape: 4, rate_hz: 2 })]), "bass/lfo1", 375);
    const soft = series(song([node("lfo1", "lfo", { shape: 4, rate_hz: 2, smooth_ms: 30 })]), "bass/lfo1", 375);
    expect(new Set(hard)).toEqual(new Set([0, 1]));
    expect(soft.some((x) => x > 0.05 && x < 0.95)).toBe(true);
    expect(Math.max(...soft)).toBeGreaterThan(0.95);
  });
  it("random: the same seed gives the same values, another seed others, and a cycle holds one value", () => {
    const mod = node("r1", "random", { rate_hz: 5 });
    const a = series(song([mod]), "bass/r1", 750), b = series(song([mod]), "bass/r1", 750), c = series(song([mod], [], [[0, 1]], { seed: 99 }), "bass/r1", 750);
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
    const distinct = new Set(a);
    expect(distinct.size).toBeGreaterThanOrEqual(9);
    expect(distinct.size).toBeLessThanOrEqual(12); // 2 s at 5 Hz: about 10 values
    const mean = [...distinct].reduce((s, x) => s + x, 0) / distinct.size;
    expect(mean).toBeGreaterThan(0.2);
    expect(mean).toBeLessThan(0.8);
  });
  it("two random nodes in one song differ (the node id is part of the seed)", () => {
    const s = song([node("r1", "random", { rate_hz: 5 }), node("r2", "random", { rate_hz: 5 })]);
    expect(series(s, "bass/r1", 300)).not.toEqual(series(s, "bass/r2", 300));
  });
  it("glide moves between values over smooth_ms (no steps larger than the glide allows)", () => {
    const v = series(song([node("r1", "random", { rate_hz: 2, smooth_ms: 200 })]), "bass/r1", 750);
    let maxStep = 0;
    for (let k = 1; k < v.length; k++) maxStep = Math.max(maxStep, Math.abs(v[k]! - v[k - 1]!));
    expect(maxStep).toBeLessThan((BLOCK / SR) * 1000 / 200 * 1.01);
    expect(new Set(v).size).toBeGreaterThan(100);
  });
  it("retrig draws a new value per note, the same at every seek", () => {
    const s = song([node("r1", "random", { rate_hz: 0.2, retrig: 1 })], [], [[1, 1], [2, 1], [3, 1]]);
    const v = series(s, "bass/r1", 900);
    const k = (beat: number) => Math.ceil((beat * 0.5 * SR) / BLOCK) + 2;
    const held = [v[k(1)]!, v[k(2)]!, v[k(3)]!];
    expect(new Set(held).size).toBe(3);
    expect(series(s, "bass/r1", 900)).toEqual(v);
  });
});

describe("envelope follower", () => {
  const clock = { seconds: 0, beat: 0, pos: 0, bpm: 120 };
  const dt = (BLOCK / SR) * 1000;
  /** Time (ms) for the value to go from 10 % to 90 % (or back) of its way. */
  function ramp(mod: Modulator, peak: number, from: number, to: number) {
    let t = 0, t10 = NaN, t90 = NaN;
    const lo = from + 0.1 * (to - from), hi = from + 0.9 * (to - from), up = to > from;
    for (let i = 0; i < 4000; i++, t += dt) {
      const v = mod.tick(clock, peak);
      if (Number.isNaN(t10) && (up ? v >= lo : v <= lo)) t10 = t;
      if (Number.isNaN(t90) && (up ? v >= hi : v <= hi)) { t90 = t; break; }
    }
    return t90 - t10;
  }
  it("rises from 10 to 90 % within attack_ms and falls within release_ms", () => {
    const mk = () => new Modulator({ key: "c/e", type: "envfollow", seed: 1, strip: "c/strip", params: { attack_ms: 50, release_ms: 300, floor_db: -60 } }, dt);
    const m = mk();
    const up = ramp(m, 1, 0, 1);
    expect(Math.abs(up - 50)).toBeLessThan(dt * 1.5);
    for (let i = 0; i < 4000; i++) m.tick(clock, 1); // settle at the top
    const down = ramp(m, 1e-9, 1, 0);
    expect(Math.abs(down - 300)).toBeLessThan(dt * 1.5);
  });
  it("maps the dB window: -30 dB with a -60 floor is one half", () => {
    const m = new Modulator({ key: "c/e", type: "envfollow", seed: 1, strip: "c/strip", params: { attack_ms: 1, release_ms: 1, floor_db: -60 } }, dt);
    for (let i = 0; i < 50; i++) m.tick(clock, 10 ** (-30 / 20));
    expect(m.value).toBeCloseTo(0.5, 3);
  });
  it("in the engine it follows another channel's level (the kick) and drives a cable", () => {
    const env = node("env1", "envfollow", { attack_ms: 5, release_ms: 150, floor_db: -50 }, { source_channel: "kick" });
    const s = psy([env], [cable("e1", fromMod("env1"), toCutoff, { min: 300, max: 6000, mode: "set" })]);
    const v = series(s, "bass/env1", 1500, { beats: 8 });
    expect(Math.max(...v)).toBeGreaterThan(0.5);
    expect(Math.min(...v.slice(200))).toBeLessThan(Math.max(...v) - 0.2); // it falls between kicks
    const { core, compiled } = engine(s);
    expect(compiled.program.bay!.modulators![0]!.strip).toBe("kick/strip");
    expect(core.readParam("bass/env1", "value")).toBe(0);
  });
});

describe("cables from modulators", () => {
  it("an LFO to the cutoff moves the parameter through the cable's range, at the block edges", () => {
    const s = song([node("lfo1", "lfo", { shape: 0, rate_hz: 1 })], [cable("c1", fromMod("lfo1"), toCutoff, { min: 200, max: 6000, mode: "set" })]);
    const { core, compiled } = engine(s);
    core.push(songEvents(s, compiled, 0, 4, SR));
    const out = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
    const cut: number[] = [];
    for (let k = 0; k < 376; k++) { core.render(k * BLOCK, BLOCK, out); cut.push(core.readParam("bass/inst", "cutoff")!); }
    expect(cut[0]).toBeCloseTo(200, 0);
    expect(cut[Math.round(0.5 * SR / BLOCK)]).toBeGreaterThan(5900);
    expect(Math.min(...cut)).toBeGreaterThanOrEqual(199);
    expect(Math.max(...cut)).toBeLessThanOrEqual(6001);
  });
  it("only the targets whose source moved are evaluated: a held S&H value evaluates once per step", () => {
    const s = song([node("lfo1", "lfo", { shape: 5, rate_hz: 2 })], [cable("c1", fromMod("lfo1"), toCutoff, { min: 200, max: 6000, mode: "set" })]);
    const r = render(s, 1.0);
    const stats = r.core.bayStats!;
    expect(stats.ticks).toBeGreaterThan(370);
    expect(stats.evals).toBeGreaterThanOrEqual(2);
    expect(stats.evals).toBeLessThanOrEqual(4); // first value + a step per half second
  });
  it("a bypassed modulator, or one that isn't in the patch, leaves its cable out", () => {
    const conn = [cable("c1", fromMod("lfo1"), toCutoff)];
    const off = compileSong(song([{ ...node("lfo1", "lfo"), bypass: true }], conn), installedModules());
    expect(off.program.bay).toBeUndefined();
    const gone = compileSong(song([], conn), installedModules());
    expect(gone.program.bay).toBeUndefined();
  });
  it("is a value edit, not a rebuild: rate, shape and sync change the parameters, not the structure; a new node or type does", () => {
    const conn = [cable("c1", fromMod("lfo1"), toCutoff)];
    const a = compileSong(song([node("lfo1", "lfo", { shape: 0, rate_hz: 1 })], conn), installedModules());
    const b = compileSong(song([node("lfo1", "lfo", { shape: 4, rate_hz: 7, sync: 3 })], conn), installedModules());
    expect(structureKey(b)).toBe(structureKey(a));
    const changes = valueChanges(a, b).filter((c) => c.key === "bass/lfo1");
    expect(changes.map((c) => c.param).sort()).toEqual(["rate_hz", "shape", "sync"]);
    const other = compileSong(song([node("lfo1", "random", { rate_hz: 1 })], conn), installedModules());
    expect(structureKey(other)).not.toBe(structureKey(a));
    const two = compileSong(song([node("lfo1", "lfo"), node("lfo2", "lfo")], conn), installedModules());
    expect(structureKey(two)).not.toBe(structureKey(a));
  });
});

describe("no jump when a rate changes while playing", () => {
  it("the phase is kept: the steepest step after a 1 Hz to 9 Hz edit stays within the new rate's slope", () => {
    const s = song([node("lfo1", "lfo", { shape: 0, rate_hz: 1 })]);
    const change = 1.3 * SR;
    const v = series(s, "bass/lfo1", 750, { events: [{ frame: Math.round(change), key: "bass/lfo1", param: "rate_hz", value: 9 }] });
    const k0 = Math.ceil(change / BLOCK);
    const slope = (rate: number) => 0.5 * 2 * Math.PI * rate * (BLOCK / SR); // the steepest step of a unit-range sine
    let before = 0, after = 0;
    for (let k = 1; k < k0; k++) before = Math.max(before, Math.abs(v[k]! - v[k - 1]!));
    for (let k = k0; k < v.length; k++) after = Math.max(after, Math.abs(v[k]! - v[k - 1]!));
    expect(before).toBeLessThanOrEqual(slope(1) * 1.001);
    expect(after).toBeLessThanOrEqual(slope(9) * 1.001);
    expect(after / slope(9)).toBeGreaterThan(0.9); // and it really does run at 9 Hz afterwards
    // the step across the edit itself is an ordinary step at the old or new rate, not a jump to the free-running phase
    expect(Math.abs(v[k0 + 1]! - v[k0]!)).toBeLessThanOrEqual(slope(9) * 1.001);
    const jumpFree = Math.abs(0.5 - 0.5 * Math.cos(2 * Math.PI * 9 * at(k0 + 1)) - v[k0 + 1]!);
    expect(jumpFree).toBeGreaterThan(0.05); // (the free-running 9 Hz phase would have been somewhere else)
  });
});

describe("determinism and the golden", () => {
  const mods = [node("lfo1", "lfo", { shape: 0, rate_hz: 2.5 }), node("rnd1", "random", { rate_hz: 6, smooth_ms: 30 })];
  const conns = [cable("c1", fromMod("lfo1"), toCutoff, { min: 200, max: 3000, mode: "set" }), cable("c2", fromMod("rnd1"), toPan, { min: -0.6, max: 0.6, mode: "set" })];
  const mk = () => psy(mods, conns);
  it("any chunk size gives the same samples (LFO to cutoff, random to pan)", () => {
    const seconds = (60 / 145) * 8;
    const ref = hash(render(mk(), seconds, 512).out);
    for (const chunk of [100, 128, 333, 4096]) expect(hash(render(mk(), seconds, chunk).out), `chunk ${chunk}`).toBe(ref);
  });
  it("the modulation is heard: the same song without cables sounds different", () => {
    const seconds = (60 / 145) * 8;
    expect(hash(render(mk(), seconds).out)).not.toBe(hash(render(psy(mods, []), seconds).out));
  });
  it("golden: a 2-bar psy song with an LFO to the bass cutoff and a gliding random to its pan", () => {
    golden("modulators-2bars", hash(render(mk(), (60 / 145) * 8).out));
  });
});

describe("cost", () => {
  it("8 modulators and 16 cables on a busy bar", () => {
    const types = ["lfo", "lfo", "lfo", "lfo", "random", "random", "envfollow", "envfollow"];
    const mods = types.map((t, i) => node(`m${i}`, t, t === "lfo" ? { shape: i, rate_hz: 3 + i } : t === "random" ? { rate_hz: 7 + i, smooth_ms: 10 } : { attack_ms: 5, release_ms: 100 }, t === "envfollow" ? { source_channel: "kick" } : {}));
    const conns = mods.flatMap((m, i) => [
      cable(`a${i}`, fromMod(m.id), toCutoff, { min: 200, max: 4000, depth: 0.2 }),
      cable(`b${i}`, fromMod(m.id), i % 2 ? toPan : { kind: "instrument", channel: "bass", param: "reso" }, { min: -0.4, max: 0.4, depth: 0.5 }),
    ]);
    const seconds = (60 / 145) * 4;
    const time = (s: Song) => { const t0 = performance.now(); render(s, seconds, 128); return performance.now() - t0; };
    time(psy());
    const plain: number[] = [], modded: number[] = [];
    for (let i = 0; i < 3; i++) { plain.push(time(psy())); modded.push(time(psy(mods, conns))); }
    const extra = Math.min(...modded) - Math.min(...plain);
    const cores = (extra / (seconds * 1000)) * 100;
    console.log(`modulators cost: 8 modulators + 16 cables add ${extra.toFixed(1)} ms per ${seconds.toFixed(2)} s of audio (${cores.toFixed(2)} % of a core); plain ${Math.min(...plain).toFixed(0)} ms, modulated ${Math.min(...modded).toFixed(0)} ms`);
    expect(render(psy(mods, conns), seconds).core.bayStats!.evals).toBeGreaterThan(16 * 100);
    expect(cores).toBeLessThan(5);
  });
});
