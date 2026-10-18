// Task A3b: the Lite effects (EQ3, Delay, Limiter, Comp, Zita, Space) and how the engine wires them:
// goldens, bypass, no jump, limiter ceiling, compressor curve, delay time, tempo events, sends, duck.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { EngineCore, Song, psyPattern, type EngineEvent } from "../src/index.ts";
import { compileSong } from "../src/engine/compile.ts";
import { songEvents } from "../src/engine/events.ts";
import { installedModules, loadModuleCode, loadModules } from "../src/node/index.ts";
import { openInstance, parameterList } from "../../synth-dsp/scripts/facts.ts";

const SR = 48000;
const B = 128;

// ---------- a bare effect instance, driven block by block with parameter changes at block starts ----------
type Change = { at: number; name: string; value: number };
/** Process `input` (two channels) through effect `id`; `params` before the first frame, `changes` at the block that holds `at`. */
function fx(id: string, input: Float32Array[], params: Record<string, number> = {}, changes: Change[] = [], read: string[] = []) {
  const code = loadModuleCode(id);
  const inst = openInstance(code.module, code.meta as never);
  const idx = new Map(parameterList(code.meta as never).map((p) => [p.name, p.index]));
  const set = (name: string, v: number) => { const i = idx.get(name); if (i === undefined) throw new Error(`${id} has no ${name}`); inst.set(i, v); };
  for (const [k, v] of Object.entries(params)) set(k, v);
  const n = input[0]!.length;
  const out = [new Float32Array(n), new Float32Array(n)];
  const meters: Record<string, Float32Array> = Object.fromEntries(read.map((r) => [r, new Float32Array(Math.ceil(n / B))]));
  const pending = [...changes].sort((a, b) => a.at - b.at);
  for (let at = 0; at < n; at += B) {
    while (pending.length && pending[0]!.at < at + B) { const c = pending.shift()!; set(c.name, c.value); }
    const len = Math.min(B, n - at);
    for (let c = 0; c < 2; c++) { inst.input(c).fill(0); inst.input(c).set(input[c]!.subarray(at, at + len)); }
    inst.compute();
    for (let c = 0; c < 2; c++) out[c]!.set(inst.output(c).subarray(0, len), at);
    for (const r of read) meters[r]![at / B] = inst.get(idx.get(r)!);
  }
  return { out, meters };
}
const sine = (n: number, hz: number, amp: number, from = 0) => Float32Array.from({ length: n }, (_, k) => (k < from ? 0 : amp * Math.sin((2 * Math.PI * hz * k) / SR)));
const stereo = (x: Float32Array) => [x, x];
let seed = 7;
const noise = (n: number, amp: number) => Float32Array.from({ length: n }, () => { seed = (seed * 1664525 + 1013904223) >>> 0; return amp * ((seed / 4294967296) * 2 - 1); });
const hash = (a: Float32Array[]) => createHash("sha256").update(Buffer.from(a[0]!.buffer, a[0]!.byteOffset, a[0]!.byteLength)).update(Buffer.from(a[1]!.buffer, a[1]!.byteOffset, a[1]!.byteLength)).digest("hex").slice(0, 16);
const db = (x: number) => 20 * Math.log10(x);
const peak = (x: Float32Array, from = 0, to = x.length) => { let m = 0; for (let k = from; k < to; k++) m = Math.max(m, Math.abs(x[k]!)); return m; };
const rmsOf = (x: Float32Array, from: number, to: number) => Math.sqrt(x.subarray(from, to).reduce((s, v) => s + v * v, 0) / (to - from));

const goldenFile = path.join(path.dirname(fileURLToPath(import.meta.url)), "goldens.json");
function golden(name: string, h: string) {
  const g = fs.existsSync(goldenFile) ? JSON.parse(fs.readFileSync(goldenFile, "utf8")) : {};
  if (process.env.UPDATE_GOLDENS || !g[name]) { g[name] = h; fs.writeFileSync(goldenFile, JSON.stringify(g, null, 2) + "\n"); }
  expect(h).toBe(g[name]);
}

// ---------- goldens ----------
describe("goldens", () => {
  const n = SR; // one second of a stab: noise burst, then a sine, both channels a little different
  const src = [Float32Array.from(noise(n, 0.4), (v, k) => (k < 4800 ? v : 0) + (k > 9600 && k < 30000 ? 0.4 * Math.sin((2 * Math.PI * 110 * k) / SR) : 0)),
    Float32Array.from(noise(n, 0.3), (v, k) => (k < 4800 ? v : 0) + (k > 9600 && k < 30000 ? 0.3 * Math.sin((2 * Math.PI * 165 * k) / SR) : 0))];
  it("eq3", () => golden("eq3-v1", hash(fx("eq3", src, { low_gain: 6, mid_gain: -5, high_gain: 9 }).out)));
  it("delay", () => golden("delay-v1", hash(fx("delay", src, { sync: 5, bpm: 145, feedback: 0.5, pingpong: 1 }).out)));
  it("limiter", () => golden("limiter-v1", hash(fx("limiter", src.map((x) => x.map((v) => v * 3)), { ceiling: -3 }).out)));
  it("comp", () => golden("comp-v1", hash(fx("comp", src, { threshold: -24, ratio: 4, makeup: 3, mix: 0.7 }).out)));
  it("zita", () => golden("zita-v2", hash(fx("zita", src, { wet: 1, low_cut: 120 }).out)));
  it("space", () => golden("space-v1", hash(fx("space", src, { wet: 1, decay: 2, low_cut: 120 }).out)));
});

// ---------- bypass ----------
describe("bypass", () => {
  const x = [noise(20000, 0.5), noise(20000, 0.5)];
  it("eq3 with all gains 0 dB returns the input bit for bit, whatever the corner frequencies", () => {
    for (const p of [{}, { low_freq: 300, mid_freq: 3000, high_freq: 12000 }]) {
      const y = fx("eq3", x, p).out;
      expect(Buffer.from(y[0]!.buffer).equals(Buffer.from(x[0]!.buffer))).toBe(true);
      expect(Buffer.from(y[1]!.buffer).equals(Buffer.from(x[1]!.buffer))).toBe(true);
    }
  });
  it("eq3 is not a pass-through when a gain is set", () => {
    const y = fx("eq3", stereo(sine(20000, 80, 0.5)), { low_gain: 12 }).out[0]!;
    expect(db(rmsOf(y, 10000, 20000) / rmsOf(sine(20000, 80, 0.5), 10000, 20000))).toBeGreaterThan(9);
  });
  it("comp at ratio 1, make-up 0 and mix 1 returns the input bit for bit", () => {
    const y = fx("comp", x, { ratio: 1, threshold: -40 }).out;
    expect(Buffer.from(y[0]!.buffer).equals(Buffer.from(x[0]!.buffer))).toBe(true);
  });
  it("limiter below the ceiling returns the input delayed by its look-ahead, bit for bit", () => {
    const y = fx("limiter", x, { ceiling: 0 }).out[0]!;
    for (let k = 96; k < 20000; k++) if (y[k] !== x[0]![k - 96]) throw new Error(`differs at ${k}`);
    for (let k = 0; k < 96; k++) expect(y[k]).toBe(0);
  });
});

// ---------- no jump ----------
const WINDOW = 64, LIMIT = 2;
const jumpRatio = (ref: Float32Array, stepped: Float32Array, at: number) => {
  let slope = 0;
  for (let k = at - 1200; k < at + 1200; k++) slope = Math.max(slope, Math.abs(ref[k]! - ref[k - 1]!));
  let jump = 0;
  for (let k = at; k < at + WINDOW; k++) jump = Math.max(jump, Math.abs(stepped[k]! - stepped[k - 1]!));
  return { slope, jump };
};
describe("moving a control during a signal does not step", () => {
  const N = 40000, AT = 25600; // the step lands on a block start
  type Case = { id: string; param: string; to: number; input: Float32Array; base?: Record<string, number>; note?: string };
  const s80 = sine(N, 80, 0.5), s220 = sine(N, 220, 0.5), s1k = sine(N, 1000, 0.5), s8k = sine(N, 8000, 0.5);
  const cases: Case[] = [
    { id: "eq3", param: "low_gain", to: 15, input: s80 }, { id: "eq3", param: "mid_gain", to: 15, input: s1k }, { id: "eq3", param: "high_gain", to: 15, input: s8k },
    { id: "eq3", param: "low_gain", to: -15, input: s80 }, { id: "eq3", param: "low_freq", to: 300, input: s220, base: { low_gain: 12 } },
    { id: "eq3", param: "mid_freq", to: 2500, input: s1k, base: { mid_gain: 12 } }, { id: "eq3", param: "high_freq", to: 3000, input: s8k, base: { high_gain: 12 } },
    ...["threshold", "ratio", "knee", "makeup", "mix", "attack", "release"].map((param): Case => ({ id: "comp", param, to: { threshold: -50, ratio: 12, knee: 20, makeup: 12, mix: 0.2, attack: 80, release: 900 }[param]!, input: s220, base: { threshold: -20, ratio: 4 } })),
    ...["ceiling", "release"].map((param): Case => ({ id: "limiter", param, to: { ceiling: -12, release: 900 }[param]!, input: sine(N, 220, 0.95), base: { ceiling: -1 } })),
    ...(["level", "feedback", "pingpong", "fb_lowpass", "fb_highpass", "time_ms", "sync", "bpm"] as const).map((param): Case => ({ id: "delay", param, to: { level: -20, feedback: 0.9, pingpong: 0, fb_lowpass: 900, fb_highpass: 800, time_ms: 137, sync: 5, bpm: 90 }[param], input: s220, base: { sync: 0, time_ms: 40, feedback: 0.6, pingpong: 1 } })),
    { id: "zita", param: "wet", to: 1, input: s220 }, { id: "zita", param: "level", to: -20, input: s220, base: { wet: 1 } },
    { id: "space", param: "wet", to: 1, input: s220 }, { id: "space", param: "level", to: -20, input: s220, base: { wet: 1 } }, { id: "space", param: "predelay", to: 30, input: s220, base: { wet: 1 } },
  ];
  for (const c of cases) {
    it(`${c.id}.${c.param}`, () => {
      const base = c.base ?? {};
      const ref = fx(c.id, stereo(c.input), base).out[0]!;
      const stepped = fx(c.id, stereo(c.input), base, [{ at: AT, name: c.param, value: c.to }]).out[0]!;
      const { slope, jump } = jumpRatio(ref, stepped, AT);
      expect(slope).toBeGreaterThan(0);
      // The reverbs, the delay and the limiter also change what they output for a long time after; only a jump counts.
      expect(jump / slope).toBeLessThan(LIMIT);
    });
  }
});

// ---------- limiter ----------
describe("limiter", () => {
  it("a +12 dB burst never passes the ceiling (sample peak; inter-sample peaks are not handled)", () => {
    const n = SR;
    for (const ceilDb of [-1, -6, -12]) {
      const c = 10 ** (ceilDb / 20);
      const bursts = [sine(n, 100, 0.5).map((v, k) => (k > 20000 && k < 30000 ? v * 4 : v)), noise(n, 0.5).map((v, k) => (k > 20000 && k < 30000 ? v * 4 : v))];
      const y = fx("limiter", bursts, { ceiling: ceilDb }, [], ["reduction"]);
      expect(Math.max(peak(y.out[0]!), peak(y.out[1]!)), `ceiling ${ceilDb}`).toBeLessThanOrEqual(c * (1 + 1e-6));
      expect(Math.max(...y.meters.reduction!)).toBeGreaterThan(0.2); // the meter sees the reduction
      // ...and the gain comes back: 0.3 s after the burst the quiet part is at its own level again
      expect(rmsOf(y.out[0]!, n - 4000, n - 200) / rmsOf(bursts[0]!, n - 4000 - 96, n - 200 - 96)).toBeGreaterThan(0.97 * Math.min(1, c / 0.5));
    }
  });
  it("a hard step from silence to full scale never passes the ceiling, with the two channels different", () => {
    const l = new Float32Array(9600).map((_, k) => (k > 4800 ? 2 : 0)), r = new Float32Array(9600).map((_, k) => (k > 4900 ? -3 : 0));
    const y = fx("limiter", [l, r], { ceiling: -1 }).out;
    expect(Math.max(peak(y[0]!), peak(y[1]!))).toBeLessThanOrEqual(10 ** (-1 / 20) * (1 + 1e-6));
  });
});

// ---------- compressor curve ----------
describe("compressor static curve", () => {
  // A constant (DC) input makes the detector settle exactly, so the output level is the curve.
  const curve = (inDb: number, thr: number, ratio: number, knee: number) => {
    const over = inDb - thr;
    if (knee === 0) return over <= 0 ? inDb : thr + over / ratio;
    if (2 * over < -knee) return inDb;
    if (2 * Math.abs(over) <= knee) return inDb + (1 / ratio - 1) * (over + knee / 2) ** 2 / (2 * knee);
    return thr + over / ratio;
  };
  for (const ratio of [2, 4, 10]) for (const knee of [0, 6]) {
    it(`ratio ${ratio}, knee ${knee} dB: output level against the formula, within 0.5 dB`, () => {
      const thr = -20;
      for (const inDb of [-40, -30, -24, -20, -17, -12, -6, -1]) {
        const v = 10 ** (inDb / 20), n = 24000;
        const y = fx("comp", stereo(new Float32Array(n).fill(v)), { threshold: thr, ratio, knee, attack: 0.1, release: 10 }).out[0]!;
        const got = db(y[n - 1]!);
        expect(Math.abs(got - curve(inDb, thr, ratio, knee)), `in ${inDb}`).toBeLessThan(0.5);
      }
    });
  }
  it("parallel mix: at mix 0.5 the output is the average of the dry and the compressed signal", () => {
    const x = stereo(new Float32Array(24000).fill(0.5));
    const full = fx("comp", x, { threshold: -30, ratio: 8, mix: 1 }).out[0]![23999]!, half = fx("comp", x, { threshold: -30, ratio: 8, mix: 0.5 }).out[0]![23999]!;
    expect(half).toBeCloseTo((0.5 + full) / 2, 4);
  });
  it("the meter reads the gain taken off", () => {
    const x = stereo(sine(24000, 220, 0.9));
    const m = fx("comp", x, { threshold: -30, ratio: 8 }, [], ["reduction"]).meters.reduction!;
    expect(m[m.length - 1]).toBeGreaterThan(0.3);
    expect(fx("comp", x, { threshold: 0 }, [], ["reduction"]).meters.reduction![100]).toBe(0);
  });
});

// ---------- delay time ----------
describe("delay time", () => {
  /** Where the first echo of a unit impulse sits: the energy-weighted position of the response after the dry frame. */
  const echoAt = (params: Record<string, number>, side: 0 | 1 = 0) => {
    const n = 100000, impulse = [new Float32Array(n), new Float32Array(n)];
    impulse[0]![0] = 1;
    const y = fx("delay", impulse, { feedback: 0, pingpong: 0, ...params }).out[side]!;
    let num = 0, den = 0;
    for (let k = 0; k < n; k++) { num += k * y[k]! * y[k]!; den += y[k]! * y[k]!; }
    return { at: num / den, energy: den };
  };
  it("1/16 at 145 BPM is 4965.5 frames, and a dotted 1/8 is 14896.6", () => {
    // Linear interpolation puts the weights of the two nearest frames on the fraction, so the energy-weighted
    // centre is not exactly the delay, but within a frame of it; the amplitude-weighted one (below) is exact.
    expect(Math.abs(echoAt({ sync: 5, bpm: 145 }).at - (0.25 * 60 / 145) * SR)).toBeLessThan(1);
    expect(Math.abs(echoAt({ sync: 4, bpm: 145 }).at - (0.75 * 60 / 145) * SR)).toBeLessThan(1);
  });
  it("the two frames that carry the echo weigh 1 - frac and frac (an exact fractional delay)", () => {
    const d = (0.25 * 60 / 145) * SR; // 4965.517...
    const n = 8000, imp = [new Float32Array(n), new Float32Array(n)];
    imp[0]![0] = 1;
    const y = fx("delay", imp, { feedback: 0, pingpong: 0, sync: 5, bpm: 145 }).out[0]!;
    const lo = Math.floor(d), f = d - lo;
    expect(y[lo]).toBeCloseTo(1 - f, 3); // the delay time is a float32: 5e-4 frame of resolution near 5000
    expect(y[lo + 1]).toBeCloseTo(f, 3);
    expect(peak(y, 0, lo - 2)).toBe(0);
  });
  it("time in ms, and the note values follow the tempo", () => {
    expect(Math.abs(echoAt({ sync: 0, time_ms: 100 }).at - 4800)).toBeLessThan(1);
    expect(Math.abs(echoAt({ sync: 3, bpm: 120 }).at - 12000)).toBeLessThan(1); // 1/8 at 120
    expect(Math.abs(echoAt({ sync: 3, bpm: 60 }).at - 24000)).toBeLessThan(1);
  });
  it("ping-pong alternates sides; without it each side repeats itself", () => {
    const n = 30000, imp = [new Float32Array(n), new Float32Array(n)];
    imp[0]![0] = 1;
    const T = 4800;
    const pp = fx("delay", imp, { sync: 0, time_ms: 100, feedback: 0.6, pingpong: 1, fb_lowpass: 20000, fb_highpass: 20 }).out;
    expect(peak(pp[0]!, T - 3, T + 3)).toBeGreaterThan(0.3); // first echo: left
    expect(peak(pp[1]!, T - 3, T + 3)).toBeLessThan(1e-6);
    expect(peak(pp[1]!, 2 * T - 3, 2 * T + 6)).toBeGreaterThan(0.2); // second: right
    const st = fx("delay", imp, { sync: 0, time_ms: 100, feedback: 0.6, pingpong: 0, fb_lowpass: 20000, fb_highpass: 20 }).out;
    expect(peak(st[1]!, 0, n)).toBeLessThan(1e-6); // a left-only input stays left
    expect(peak(st[0]!, 2 * T - 3, 2 * T + 6)).toBeGreaterThan(0.2);
  });
  it("the maximum is 2 s", () => {
    expect(Math.abs(echoAt({ sync: 0, time_ms: 2000 }).at - 96000)).toBeLessThan(1);
  });
});

// ---------- the engine: tempo events, sends, duck ----------
const inst = (type: string, params: Record<string, number> = {}) => ({ nodes: [{ id: "inst", module: { id: type, version: "0.2.0" }, state: { params } }] });
const fxNode = (id: string, type: string, params: Record<string, number> = {}) => ({ id, module: { id: type, version: "0.1.0" }, state: { params } });
function liteSong(over: Record<string, unknown> = {}) {
  const p = psyPattern({ idPrefix: "p", bars: 1 });
  return Song.parse({
    schemaVersion: 1, id: "lite", title: "Lite", created: "x", updated: "x", tempo: [{ beat: 0, bpm: 145 }],
    channels: [
      { id: "kick", name: "Kick", kind: "instrument", instrument: inst("kick") },
      { id: "bass", name: "Bass", kind: "instrument", instrument: inst("psybass"), duckFrom: { channel: "kick", depthDb: 4 },
        inserts: { nodes: [fxNode("eq", "eq3", { low_gain: 3 }), fxNode("cmp", "comp", { threshold: -24, ratio: 3, mix: 0.6 })] },
        sends: [{ bus: "verb", levelDb: -10 }, { bus: "echo", levelDb: -8 }] },
    ],
    buses: [
      { id: "verb", name: "Reverb", kind: "return", inserts: { nodes: [fxNode("z", "zita", { wet: 1 })] } },
      { id: "echo", name: "Delay", kind: "return", inserts: { nodes: [fxNode("d", "delay", { sync: 4 })] } },
    ],
    master: { inserts: { nodes: [fxNode("lim", "limiter", { ceiling: -1 })] } },
    patterns: [{ id: "roll", kind: "midi", name: "Roll", lengthBeats: 4, notes: { kick: p.kick, bass: p.bass } }],
    lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "roll", start: 0, length: 4 }] }],
    ...over,
  });
}
/** An offline render as an export makes it: with the one output guard in the graph (playback's is the browser's). */
function renderSong(song: Song, seconds: number, beat0 = 0) {
  const compiled = compileSong(song, installedModules(), { outputGuard: true });
  const core = new EngineCore({ ...compiled.program, modules: loadModules(compiled.types) }, SR);
  const frames = Math.round(seconds * SR);
  core.push(songEvents(song, compiled, beat0, beat0 + seconds * 145 / 60, SR));
  const out = [new Float32Array(frames), new Float32Array(frames)];
  for (let at = 0; at < frames; at += 512) core.render(at, Math.min(512, frames - at), out, at);
  return { out, core, compiled };
}

describe("the Lite chain in the engine", () => {
  it("compiles eq, comp, sends, two return buses and a master limiter, and renders finite audio under the ceiling", () => {
    const { out, compiled, core } = renderSong(liteSong(), 3);
    expect(compiled.latency).toBe(2 * installedModules().get("limiter")!.latencySamples); // insert + final output guard
    expect(out[0]!.every(Number.isFinite)).toBe(true);
    expect(peak(out[0]!)).toBeGreaterThan(0.05);
    expect(Math.max(peak(out[0]!), peak(out[1]!))).toBeLessThanOrEqual(10 ** (-1 / 20) * (1 + 1e-6));
    expect(core.readParam("master/lim", "reduction")).toBeTypeOf("number");
    expect(core.readParam("bass/cmp", "reduction")).toBeTypeOf("number");
    expect(core.readParam("bass/cmp", "nope")).toBeUndefined();
  });
  it("songEvents sends the song's tempo to the delay at the window start and at each tempo change", () => {
    const song = liteSong({ tempo: [{ beat: 0, bpm: 145 }, { beat: 2, bpm: 100 }] });
    const compiled = compileSong(song, installedModules());
    const ev = songEvents(song, compiled, 0, 4, SR).filter((e) => e.param === "bpm" && e.key.startsWith("echo/"));
    expect(ev.map((e) => [e.key, e.value])).toEqual([["echo/d", 145], ["echo/d", 100]]);
    expect(ev[1]!.frame).toBeGreaterThan(ev[0]!.frame);
    expect(songEvents(song, compiled, 3, 4, SR).filter((e) => e.param === "bpm" && e.key.startsWith("echo/")).map((e) => e.value)).toEqual([100]);
  });
  it("the delay send lands one dotted 1/8 after the note (tempo reaches the module through the events)", () => {
    // A single bass note into the delay bus only: the echo starts 0.75 beat later than the dry note.
    const p = { id: "n", pitch: 31, start: 0, duration: 0.25, velocity: 1, slide: false };
    const song = Song.parse({
      schemaVersion: 1, id: "d", title: "D", created: "x", updated: "x", tempo: [{ beat: 0, bpm: 120 }],
      channels: [{ id: "bass", name: "Bass", kind: "instrument", instrument: inst("psybass", { cutoff: 2000 }), mute: false, volDb: -96, sends: [{ bus: "echo", levelDb: 0, pre: true }] }],
      buses: [{ id: "echo", name: "Delay", kind: "return", inserts: { nodes: [fxNode("d", "delay", { sync: 4, feedback: 0, pingpong: 0 })] } }],
      patterns: [{ id: "p", kind: "midi", name: "P", lengthBeats: 4, notes: { bass: [p] } }],
      lanes: [{ id: "L", blocks: [{ id: "b", pattern: "p", start: 0, length: 4 }] }],
    });
    const { out } = renderSong(song, 1.5);
    const onset = (from: number) => { let k = from; while (Math.abs(out[0]![k]!) < 0.01) k++; return k; };
    const dry = onset(0); // pre-fader send: the dry channel is at -96 dB, so this is the first echo
    expect(Math.abs(dry - 0.75 * 0.5 * SR)).toBeLessThan(400);
  });
  it("a send with the delay off (feedback 0, send at -96 dB) leaves the dry render bit for bit", () => {
    const dry = liteSong({ buses: [], master: { inserts: { nodes: [] } } });
    const base = Song.parse({ ...dry, channels: dry.channels.map((c) => ({ ...c, sends: [] })) });
    const wired = Song.parse({ ...dry, buses: [{ id: "echo", name: "Delay", kind: "return", inserts: { nodes: [fxNode("d", "delay", { feedback: 0 })] } }], channels: dry.channels.map((c) => ({ ...c, sends: [{ bus: "echo", levelDb: -96 }] })) });
    const a = renderSong(base, 1).out, b = renderSong(wired, 1).out;
    expect(Buffer.from(a[0]!.buffer).equals(Buffer.from(b[0]!.buffer))).toBe(true);
  });
  it("a send switched off with `on: false` compiles to silence and keeps its level", () => {
    const song = liteSong();
    const withOff = { ...song, channels: song.channels.map((c) => (c.id === "bass" ? { ...c, sends: c.sends.map((s) => ({ ...s, on: false })) } : c)) } as unknown as Song;
    const strips = (s: Song) => Object.fromEntries(compileSong(s, installedModules()).program.units.filter((u) => u.kind === "strip" && u.key.includes("/send/")).map((u) => [u.key, (u as { gainDb?: number }).gainDb]));
    expect(strips(song)["bass/send/verb"]).toBe(-10);
    expect(strips(withOff)["bass/send/verb"]).toBe(-96);
    expect(withOff.channels.find((c) => c.id === "bass")!.sends[0]!.levelDb).toBe(-10);
  });
});

describe("duck", () => {
  it("dips a sustained sound at each kick, by the depth, and recovers (an instrument channel standing in for a long take)", () => {
    const kick = [0, 1, 2, 3].map((b) => ({ id: `k${b}`, pitch: 36, start: b, duration: 0.25, velocity: 1, slide: false }));
    const pad = [{ id: "n", pitch: 43, start: 0, duration: 4, velocity: 1, slide: false }];
    const mk = (duck: boolean) => Song.parse({
      schemaVersion: 1, id: "dk", title: "Duck", created: "x", updated: "x", tempo: [{ beat: 0, bpm: 120 }],
      channels: [{ id: "kick", name: "K", kind: "instrument", instrument: inst("kick"), volDb: -96 }, { id: "pad", name: "P", kind: "instrument", instrument: inst("psybass", { cutoff: 600, sustain: 1, env_amount: 0 }), ...(duck ? { duckFrom: { channel: "kick", depthDb: 9, attackMs: 2, releaseMs: 120 } } : {}) }],
      patterns: [{ id: "p", kind: "midi", name: "P", lengthBeats: 4, notes: { kick, pad } }], lanes: [{ id: "L", blocks: [{ id: "b", pattern: "p", start: 0, length: 4 }] }],
    });
    const a = renderSong(mk(false), 2).out[0]!, b = renderSong(mk(true), 2).out[0]!;
    const beat = SR / 2;
    const ratioAt = (k: number, len = 240) => rmsOf(b, k, k + len) / rmsOf(a, k, k + len);
    expect(db(ratioAt(beat + 200))).toBeLessThan(-6); // in the dip, just after the second kick
    expect(Math.abs(db(ratioAt(beat + Math.round(0.45 * SR))))).toBeLessThan(0.5); // recovered before the next kick
  });
  it("an audio channel can be ducked from the kick's notes: the compiler wires the strip and songEvents sends the ramps", () => {
    const kick = [0, 1].map((b) => ({ id: `k${b}`, pitch: 36, start: b, duration: 0.25, velocity: 1, slide: false }));
    const song = Song.parse({
      schemaVersion: 1, id: "au", title: "Audio duck", created: "x", updated: "x", tempo: [{ beat: 0, bpm: 120 }],
      channels: [{ id: "kick", name: "K", kind: "instrument", instrument: inst("kick") }, { id: "take", name: "Lyria", kind: "audio", duckFrom: { channel: "kick", depthDb: 6 } }],
      patterns: [{ id: "p", kind: "midi", name: "P", lengthBeats: 2, notes: { kick } }], lanes: [{ id: "L", blocks: [{ id: "b", pattern: "p", start: 0, length: 2 }] }],
    });
    const compiled = compileSong(song, installedModules());
    expect(compiled.ducks).toEqual([{ strip: "take/strip", from: "kick", depthDb: 6, attackMs: 1, releaseMs: 60 }]);
    const ramps = songEvents(song, compiled, 0, 2, SR).filter((e) => e.key === "take/strip" && e.param === "duck");
    expect(ramps.length).toBeGreaterThanOrEqual(6); // three points per kick
    expect(Math.min(...ramps.map((r) => r.value!))).toBeCloseTo(10 ** (-6 / 20), 3);
  });
});
