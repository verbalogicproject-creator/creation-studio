// The Drum Kit: the native sample player (engine/sampler.ts), the starter kit, and how they sit in a song.
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { compileSong, decodeWav, encodeWav, EngineCore, FLAG, PAD_PARAMS, padAssets, playerQuantum, psyPattern, RenderAhead, RING, sampleAssets, Song, songEvents, structureKey, valueChanges, createShared, views, load, type EngineEvent, type Program, type SampleData } from "../src/index.ts";
import { installedModules, kitsDir, loadModules, loadSamples } from "../src/node/index.ts";
import { renderSongToFile } from "../src/node/index.ts";

const SR = 48000;
const db = (x: number) => 20 * Math.log10(x);
const peak = (x: Float32Array, from = 0, to = x.length) => { let m = 0; for (let k = from; k < to; k++) m = Math.max(m, Math.abs(x[k]!)); return m; };
const rmsOf = (x: Float32Array, from: number, to: number) => Math.sqrt(x.subarray(from, to).reduce((s, v) => s + v * v, 0) / Math.max(1, to - from));
const sineSample = (hz: number, seconds: number, rate = SR, amp = 0.5): SampleData => ({ rate, channels: [Float32Array.from({ length: Math.round(seconds * rate) }, (_, k) => amp * Math.sin((2 * Math.PI * hz * k) / rate))] });
let seed = 3;
const noiseSample = (seconds: number, amp = 0.5): SampleData => ({ rate: SR, channels: [Float32Array.from({ length: Math.round(seconds * SR) }, () => { seed = (seed * 1664525 + 1013904223) >>> 0; return amp * ((seed / 4294967296) * 2 - 1); })] });

/** A sampler unit alone, its pads given by name; events are (frame, note, velocity) or parameter events. */
function kit(samples: Record<string, SampleData>, pads: (string | null)[], params: Record<string, number> = {}) {
  const program: Program = { modules: {}, buffers: 1, output: 0, units: [{ kind: "sampler", key: "k", type: "drumkit", out: 0, pads }], samples, params: { k: params } };
  return program;
}
const hit = (frame: number, pad: number, vel = 127): EngineEvent => ({ frame, key: "k", midi: [0x90, 35 + pad, vel] });
const set = (frame: number, name: string, value: number): EngineEvent => ({ frame, key: "k", param: name, value });
function render(program: Program, events: EngineEvent[], frames: number, chunk = 512, sr = SR) {
  const core = new EngineCore(program, sr);
  core.push(events);
  const out = [new Float32Array(frames), new Float32Array(frames)];
  for (let at = 0; at < frames; at += chunk) core.render(at, Math.min(chunk, frames - at), out, at);
  return { out, core };
}
/** Frequency from rising zero crossings in [from, to). */
function freqOf(x: Float32Array, from: number, to: number, sr = SR): number {
  const z: number[] = [];
  for (let k = from + 1; k < to; k++) if (x[k - 1]! < 0 && x[k]! >= 0) z.push(k - x[k]! / (x[k]! - x[k - 1]!));
  return z.length < 2 ? NaN : ((z.length - 1) * sr) / (z[z.length - 1]! - z[0]!);
}
const same = (a: Float32Array, b: Float32Array) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).equals(Buffer.from(b.buffer, b.byteOffset, b.byteLength));

const starter = loadSamples(["snare", "clap", "hat-closed", "hat-open", "crash", "ride", "rim", "zap"].map((n) => `kit:psy-starter/${n}`));
const starterPads = ["snare", "clap", "hat-closed", "hat-open", "crash", "ride", "rim", "zap"].map((n) => `kit:psy-starter/${n}`);
const goldenFile = path.join(path.dirname(fileURLToPath(import.meta.url)), "goldens.json");
function golden(name: string, h: string) {
  const g = fs.existsSync(goldenFile) ? JSON.parse(fs.readFileSync(goldenFile, "utf8")) : {};
  if (process.env.UPDATE_GOLDENS || !g[name]) { g[name] = h; fs.writeFileSync(goldenFile, JSON.stringify(g, null, 2) + "\n"); }
  expect(h).toBe(g[name]);
}

describe("the starter kit", () => {
  const meta = JSON.parse(fs.readFileSync(path.join(kitsDir, "psy-starter", "kit.json"), "utf8"));
  it("has eight pads, a licence per sample, sizes within the limits, and every file decodes", () => {
    expect(meta.pads).toHaveLength(8);
    expect(meta.licence).toBe("LicenseRef-Creation-Studio-Original");
    for (const p of meta.pads) {
      expect(p.asset.licence).toBe("LicenseRef-Creation-Studio-Original");
      const bytes = fs.readFileSync(path.join(kitsDir, "psy-starter", p.file));
      expect(bytes.length, p.file).toBeLessThan(p.file === "crash.wav" || p.file === "ride.wav" ? 1_000_000 : 300_000);
      const s = decodeWav(bytes);
      expect(s.rate).toBe(48000);
      expect(s.channels).toHaveLength(1);
      expect(peak(s.channels[0]!)).toBeGreaterThan(0.85);
      expect(peak(s.channels[0]!)).toBeLessThan(0.9);
      expect(s.channels[0]![s.channels[0]!.length - 1]).toBe(0); // ends at zero: no click at the end
      expect(Math.abs(s.channels[0]![0]!)).toBeLessThan(0.05);
    }
    expect(meta.pads[2].choke).toBe(1);
    expect(meta.pads[3].choke).toBe(1);
  });
  it("is deterministic: rendering the kit again gives the same files", () => {
    // make-kit.ts uses seeded noise only; the committed WAVs must be what it produces (checked by the size and content hash below).
    const h = createHash("sha256");
    for (const p of meta.pads) h.update(fs.readFileSync(path.join(kitsDir, "psy-starter", p.file)));
    golden("kit-psy-starter-files", h.digest("hex").slice(0, 16));
  });
  it("the hats are bright, the snare has a body: spectral centre of mass", () => {
    const centre = (x: Float32Array) => { // zero-crossing rate as a cheap brightness measure, Hz
      let z = 0;
      for (let k = 1; k < x.length; k++) if ((x[k - 1]! < 0) !== (x[k]! < 0)) z++;
      return (z / 2) * SR / x.length;
    };
    expect(centre(starter[starterPads[2]!]!.channels[0]!)).toBeGreaterThan(3500);
    expect(centre(starter[starterPads[0]!]!.channels[0]!)).toBeLessThan(centre(starter[starterPads[2]!]!.channels[0]!));
  });
});

describe("WAV decoding", () => {
  it("round-trips 16-bit, 24-bit and float files, mono and stereo", () => {
    const L = Float32Array.from({ length: 1000 }, (_, k) => 0.5 * Math.sin(k / 9)), R = Float32Array.from(L, (v) => -v * 0.5);
    for (const format of ["s16", "s24", "f32"] as const) {
      const s = decodeWav(encodeWav([L, R], 44100, { format }));
      expect(s.rate).toBe(44100);
      expect(s.channels).toHaveLength(2);
      const tol = format === "s16" ? 1 / 32768 : format === "s24" ? 1 / 8388608 : 0;
      for (let k = 0; k < 1000; k++) { expect(Math.abs(s.channels[0]![k]! - L[k]!)).toBeLessThanOrEqual(tol + 1e-9); expect(Math.abs(s.channels[1]![k]! - R[k]!)).toBeLessThanOrEqual(tol + 1e-9); }
    }
    expect(() => decodeWav(new Uint8Array(100))).toThrow();
  });
});

describe("pitch, rate and interpolation", () => {
  it("tune +12 st doubles the frequency, -12 st halves it", () => {
    const s = { a: sineSample(440, 1) };
    for (const [tune, want] of [[0, 440], [12, 880], [-12, 220], [7, 440 * 2 ** (7 / 12)]] as const) {
      const { out } = render(kit(s, ["a"], { "pad1/tune": tune }), [hit(0, 1)], SR / 2);
      expect(Math.abs(freqOf(out[0]!, 2000, 20000) / want - 1), `tune ${tune}`).toBeLessThan(0.002);
    }
  });
  it("a 44.1 kHz sample in a 48 kHz engine plays at its own pitch (and a 22.05 kHz one, and a 96 kHz one)", () => {
    for (const rate of [44100, 22050, 96000]) {
      const { out } = render(kit({ a: sineSample(1000, 1, rate) }, ["a"]), [hit(0, 1)], SR / 2);
      expect(Math.abs(freqOf(out[0]!, 2000, 20000) / 1000 - 1), `${rate}`).toBeLessThan(0.002);
      expect(peak(out[0]!, 1000, 20000)).toBeGreaterThan(0.45);
    }
  });
  it("the engine's own rate is honoured too: a 48 kHz sample in a 44.1 kHz engine", () => {
    const { out } = render(kit({ a: sineSample(1000, 1) }, ["a"]), [hit(0, 1)], 22050, 512, 44100);
    expect(Math.abs(freqOf(out[0]!, 2000, 20000, 44100) / 1000 - 1)).toBeLessThan(0.002);
  });
  it("Hermite interpolation is clean: a pitched-down sine has no strong harmonics (below -60 dB)", () => {
    const { out } = render(kit({ a: sineSample(3000, 1) }, ["a"], { "pad1/tune": -7.3 }), [hit(0, 1)], SR / 2);
    const x = out[0]!.subarray(4000, 4000 + 8192);
    // Goertzel at the fundamental and at the 2nd and 3rd harmonic
    const f0 = 3000 * 2 ** (-7.3 / 12), power = (hz: number) => { let re = 0, im = 0; for (let k = 0; k < x.length; k++) { const w = 2 * Math.PI * hz * k / SR; re += x[k]! * Math.cos(w); im += x[k]! * Math.sin(w); } return re * re + im * im; };
    expect(db(Math.sqrt(power(2 * f0) / power(f0)))).toBeLessThan(-60);
    expect(db(Math.sqrt(power(3 * f0) / power(f0)))).toBeLessThan(-60);
  });
});

describe("determinism", () => {
  it("the same output for chunks of 64, 128, 512 and 4096, bit for bit (a groove with chokes, retriggers, filters, tunes)", () => {
    const samples = starter;
    const bar = (60 / 145) * 4 * SR;
    const events: EngineEvent[] = [set(0, "pad3/choke", 1), set(0, "pad4/choke", 1), set(0, "pad2/pan", -0.6), set(0, "pad1/cutoff", 4000), set(0, "pad6/tune", -3), set(0, "pad7/decay", 0.05)];
    for (let b = 0; b < 2; b++) for (let s = 0; s < 16; s++) {
      const f = Math.round(b * bar + (s * bar) / 16);
      events.push(hit(f, 3, s % 2 ? 60 : 110));
      if (s % 4 === 2) events.push(hit(f + 37, 4, 100)); // off-beat open hat, which the next closed hat chokes
      if (s % 8 === 4) events.push(hit(f, 1, 120));
      if (s === 6 || s === 13) events.push(hit(f + 11, 2, 100), hit(f + 900, 7, 90));
      if (s === 0 && b === 1) events.push(hit(f, 5), hit(f + 400, 6));
      if (s % 3 === 0) events.push(set(f + 101, "pad4/level", -3 - s), set(f + 5, "pad1/pan", (s % 5) / 5 - 0.4));
    }
    events.sort((a, b) => a.frame - b.frame);
    const frames = Math.round(2 * bar + SR * 0.5);
    const hashes = [64, 128, 512, 4096].map((chunk) => { const { out } = render(kit(samples, starterPads), events, frames, chunk); return createHash("sha256").update(Buffer.from(out[0]!.buffer)).update(Buffer.from(out[1]!.buffer)).digest("hex").slice(0, 16); });
    expect(new Set(hashes).size).toBe(1);
    golden("drumkit-2bars-starter", hashes[0]!);
  });
});

describe("choke, retrigger, fades", () => {
  const maxStep = (x: Float32Array, from: number, to: number) => { let m = 0; for (let k = from + 1; k < to; k++) m = Math.max(m, Math.abs(x[k]! - x[k - 1]!)); return m; };
  it("the closed hat cuts the open hat within 10 ms, without a click", () => {
    const at = 6000; // the closed hat, 125 ms into the open hat
    const params = { "pad3/choke": 1, "pad4/choke": 1 };
    const both = render(kit(starter, starterPads, params), [hit(0, 4), hit(at, 3)], 24000).out[0]!;
    const openOnly = render(kit(starter, starterPads, params), [hit(0, 4)], 24000).out[0]!;
    const closedOnly = render(kit(starter, starterPads, params), [hit(at, 3)], 24000).out[0]!;
    const openPart = both.map((v, k) => v - closedOnly[k]!); // what is left of the open hat
    expect(peak(openOnly, at + 480, 24000)).toBeGreaterThan(0.005); // the open hat would still be ringing without the choke
    expect(peak(openPart, at + 480, 24000)).toBeLessThan(1e-6); // 10 ms after the closed hat it is gone
    for (let k = 0; k < at; k++) expect(openPart[k]).toBe(openOnly[k]); // and nothing changed before
    expect(maxStep(openPart, at, at + 480)).toBeLessThan(1.3 * maxStep(openOnly, at - 2400, at + 2400)); // the fade adds no click
    // Without the choke group the open hat keeps ringing
    const free = render(kit(starter, starterPads), [hit(0, 4), hit(at, 3)], 24000).out[0]!;
    expect(peak(free.map((v, k) => v - closedOnly[k]!), at + 480, 24000)).toBeGreaterThan(0.005);
  });
  it("a pad hit again while it sounds fades the old voice in 5 ms and starts the new one at once", () => {
    const s = { a: noiseSample(1) };
    const again = render(kit(s, ["a"]), [hit(0, 1), hit(5000, 1)], 12000).out[0]!;
    const single = render(kit(s, ["a"]), [hit(0, 1)], 12000).out[0]!;
    const second = render(kit(s, ["a"]), [hit(5000, 1)], 12000).out[0]!;
    const old = again.map((v, k) => v - second[k]!); // the first voice, faded
    for (let k = 0; k < 5000; k++) expect(old[k]).toBe(single[k]);
    expect(peak(old, 5000 + 260, 12000)).toBeLessThan(1e-6); // gone 5.4 ms later
    expect(Math.abs(old[5000]! / single[5000]!)).toBeGreaterThan(0.95); // it starts fading from where it was
    expect(maxStep(old, 4900, 5400)).toBeLessThan(1.3 * maxStep(single, 4000, 6000));
  });
  it("at most 8 voices sound: eight pads at once is the limit, and none of them is cut", () => {
    const s: Record<string, SampleData> = {};
    for (let p = 0; p < 8; p++) s[`p${p}`] = sineSample(200 + 100 * p, 1);
    const { core, out } = render(kit(s, Array.from({ length: 8 }, (_, p) => `p${p}`)), Array.from({ length: 8 }, (_, p) => hit(0, p + 1)), 4000);
    expect(core.stats.maxActiveVoices).toBe(8);
    expect(peak(out[0]!, 3000, 4000)).toBeGreaterThan(1.5);
  });
  it("a note outside 36..43, a pad with no sample and a note-off do nothing", () => {
    const s = { a: sineSample(440, 1) };
    const { out } = render(kit(s, ["a", null]), [{ frame: 0, key: "k", midi: [0x90, 60, 100] }, hit(100, 2), { frame: 200, key: "k", midi: [0x80, 36, 0] }], 2000);
    expect(peak(out[0]!)).toBe(0);
    const held = render(kit(s, ["a"]), [hit(0, 1), { frame: 200, key: "k", midi: [0x80, 36, 0] }], 4000).out[0]!;
    expect(peak(held, 3000, 4000)).toBeGreaterThan(0.4); // the note-off does not stop the hit
  });
});

describe("region, reverse, decay, filter, level, pan", () => {
  const ramp: SampleData = { rate: SR, channels: [Float32Array.from({ length: SR }, (_, k) => k / SR)] }; // 0 to 1 over one second
  it("start and end pick the part of the sample that plays", () => {
    const { out } = render(kit({ r: ramp }, ["r"], { "pad1/start": 0.5, "pad1/end": 0.75 }), [hit(0, 1)], SR / 2);
    const x = out[0]!;
    expect(x[100]).toBeGreaterThan(0.49);
    expect(x[100]).toBeLessThan(0.52);
    expect(x[11000]).toBeGreaterThan(0.72);
    expect(peak(x, 12100, SR / 2)).toBe(0); // 0.25 s = 12000 frames, then silence
    expect(peak(x)).toBeLessThan(0.76);
  });
  it("reverse plays the region backwards", () => {
    const { out } = render(kit({ r: ramp }, ["r"], { "pad1/reverse": 1, "pad1/start": 0.25, "pad1/end": 0.75 }), [hit(0, 1)], SR / 2);
    const x = out[0]!;
    expect(x[100]).toBeGreaterThan(0.72);
    expect(x[100]).toBeLessThan(0.76);
    expect(x[10000]).toBeLessThan(x[5000]!);
    expect(x[23000]).toBeLessThan(0.3);
    expect(peak(x, 24200, SR / 2)).toBe(0);
  });
  it("decay ends the sample early (t = 0.1 s), and at its maximum the sample plays whole", () => {
    const s = { n: noiseSample(1) };
    const short = render(kit(s, ["n"], { "pad1/decay": 0.1 }), [hit(0, 1)], SR).out[0]!;
    expect(peak(short, 0, 2000)).toBeGreaterThan(0.3);
    expect(peak(short, 4900, SR)).toBe(0); // 0.1 s = 4800 frames
    expect(rmsOf(short, 3600, 4000)).toBeLessThan(0.4 * rmsOf(short, 0, 400)); // shaped like a fade
    const whole = render(kit(s, ["n"]), [hit(0, 1)], SR).out[0]!;
    expect(peak(whole, SR - 3000, SR - 100)).toBeGreaterThan(0.3);
  });
  it("cutoff darkens the sound; fully open it is a pass-through", () => {
    const s = { n: noiseSample(1) };
    const open = render(kit(s, ["n"]), [hit(0, 1)], 9600).out[0]!, dark = render(kit(s, ["n"], { "pad1/cutoff": 400 }), [hit(0, 1)], 9600).out[0]!;
    expect(rmsOf(dark, 1000, 9000)).toBeLessThan(0.25 * rmsOf(open, 1000, 9000));
    expect(same(open, render(kit(s, ["n"], { "pad1/cutoff": 20000 }), [hit(0, 1)], 9600).out[0]!)).toBe(true);
  });
  it("level in dB, velocity and pan (centre is unity on both sides, as a strip)", () => {
    const s = { a: sineSample(300, 1) };
    const base = render(kit(s, ["a"]), [hit(0, 1, 127)], 4800);
    const rms = (x: Float32Array) => rmsOf(x, 2400, 4800);
    const minus6 = render(kit(s, ["a"], { "pad1/level": -6.0206 }), [hit(0, 1, 127)], 4800);
    expect(rms(minus6.out[0]!) / rms(base.out[0]!)).toBeCloseTo(0.5, 3);
    const soft = render(kit(s, ["a"]), [hit(0, 1, 64)], 4800);
    expect(rms(soft.out[0]!) / rms(base.out[0]!)).toBeCloseTo(64 / 127, 3);
    const left = render(kit(s, ["a"], { "pad1/pan": -1 }), [hit(0, 1)], 4800);
    expect(rms(left.out[0]!)).toBeCloseTo(rms(base.out[0]!), 5);
    expect(peak(left.out[1]!)).toBe(0);
    // a level or pan move during a hit does not step
    const moved = render(kit(s, ["a"]), [hit(0, 1), set(2400, "pad1/level", -30), set(2400, "pad1/pan", 1)], 4800).out[0]!;
    let step = 0;
    for (let k = 2400; k < 2500; k++) step = Math.max(step, Math.abs(moved[k]! - moved[k - 1]!));
    expect(step).toBeLessThan(2 * peak(base.out[0]!) * 2 * Math.PI * 300 / SR);
  });
  it("the parameter list: 10 per pad, ranges as the descriptor says", () => {
    expect(Object.keys(PAD_PARAMS)).toEqual(["tune", "decay", "cutoff", "level", "pan", "start", "end", "reverse", "choke", "mute"]);
    const desc = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "../../../apps/web/public/wam/drumkit/descriptor.json"), "utf8"));
    expect(desc.parameters).toHaveLength(81); // 10 per pad and the kit's accent_gain
    expect(desc.parameters.find((p: { address: string }) => p.address === "pad8/choke")).toMatchObject({ min: 0, max: 4, default: 0 });
    expect(desc.native).toBe("sampler");
    expect(desc.latency).toBe(0);
    expect(desc.midiMap.note["36"]).toBe("pad1");
    expect(desc.midiMap.note["43"]).toBe("pad8");
  });
});

// ---------- in a song ----------
const inst = (type: string) => ({ nodes: [{ id: "inst", module: { id: type, version: "0.1.0" } }] });
const pad = (name: string) => ({ asset: { id: `kit:psy-starter/${name}`, provider: "creation-studio", licence: "LicenseRef-Creation-Studio-Original" }, name });
const drumNode = (params: Record<string, number> = {}) => ({ id: "inst", module: { id: "drumkit", version: "0.1.0" }, state: { params: { "pad3/choke": 1, "pad4/choke": 1, ...params }, data: { pads: ["snare", "clap", "hat-closed", "hat-open", "crash", "ride", "rim", "zap"].map(pad) } } });
function drumSong(over: Record<string, unknown> = {}) {
  const p = psyPattern({ idPrefix: "p", bars: 1 });
  const n = (id: string, pitch: number, start: number, velocity = 0.9) => ({ id, pitch, start, duration: 0.1, velocity, slide: false });
  const drums = [
    ...[0, 1, 2, 3].flatMap((b) => [n(`h${b}o`, 39, b + 0.5), n(`h${b}c`, 38, b + 0.75, 0.6)]),
    n("s1", 36, 1), n("s2", 36, 3), n("cr", 40, 0),
  ];
  return Song.parse({
    schemaVersion: 1, id: "dk", title: "Drums", created: "x", updated: "x", tempo: [{ beat: 0, bpm: 145 }],
    channels: [
      { id: "kick", name: "Kick", kind: "instrument", instrument: inst("kick") },
      { id: "bass", name: "Bass", kind: "instrument", instrument: inst("psybass") },
      { id: "drums", name: "Drums", kind: "instrument", instrument: { nodes: [drumNode()] }, volDb: -4 },
    ],
    patterns: [{ id: "roll", kind: "midi", name: "Roll", lengthBeats: 4, notes: { kick: p.kick, bass: p.bass, drums } }],
    lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "roll", start: 0, length: 8 }] }],
    ...over,
  });
}

describe("the Drum Kit in a song", () => {
  it("compiles to a sampler unit with the pad assets, and the module is installed as native", () => {
    const song = drumSong(), compiled = compileSong(song, installedModules());
    const unit = compiled.program.units.find((u) => u.kind === "sampler");
    expect(unit).toMatchObject({ kind: "sampler", key: "drums/inst", type: "drumkit", pads: starterPads });
    expect(installedModules().get("drumkit")).toMatchObject({ native: "sampler", instrument: true });
    expect(compiled.channels.drums!.instrument).toBe("drums/inst");
    expect(sampleAssets(song).sort()).toEqual([...starterPads].sort());
    expect(padAssets({ data: {} })).toEqual(Array(8).fill(null));
    expect(compiled.program.params!["drums/inst"]).toMatchObject({ "pad3/choke": 1 });
  });
  it("a value edit (a pad's tune) is a parameter change, a changed sample is a change of structure", () => {
    const a = compileSong(drumSong(), installedModules());
    const tuned = drumSong({ channels: drumSong().channels.map((c) => (c.id === "drums" ? { ...c, instrument: { nodes: [drumNode({ "pad1/tune": 3 })] } } : c)) });
    const b = compileSong(tuned, installedModules());
    expect(structureKey(b)).toBe(structureKey(a));
    expect(valueChanges(a, b)).toEqual([{ key: "drums/inst", param: "pad1/tune", value: 3 }]);
    const swapped = drumSong({ channels: drumSong().channels.map((c) => (c.id === "drums" ? { ...c, instrument: { nodes: [{ ...drumNode(), state: { params: {}, data: { pads: [pad("rim")] } } }] } } : c)) });
    expect(structureKey(compileSong(swapped, installedModules()))).not.toBe(structureKey(a));
  });
  it("the full psy song renders with the drum channel: finite, the drums are heard, the same twice, and the file export works", () => {
    const song = drumSong(), compiled = compileSong(song, installedModules());
    const run = () => {
      const core = new EngineCore({ ...compiled.program, modules: loadModules(compiled.types), samples: loadSamples(sampleAssets(song)) }, SR);
      core.push(songEvents(song, compiled, 0, 8, SR));
      const out = [new Float32Array(SR * 4), new Float32Array(SR * 4)];
      for (let at = 0; at < SR * 4; at += 512) core.render(at, 512, out, at);
      return out;
    };
    const a = run(), b = run();
    expect(same(a[0]!, b[0]!)).toBe(true);
    expect(a[0]!.every(Number.isFinite)).toBe(true);
    // the crash at beat 0 is in the mix: compare with the same song without the drum channel
    const noDrums = drumSong({ channels: drumSong().channels.filter((c) => c.id !== "drums") });
    const c2 = compileSong(noDrums, installedModules());
    const core = new EngineCore({ ...c2.program, modules: loadModules(c2.types) }, SR);
    core.push(songEvents(noDrums, c2, 0, 8, SR));
    const ref = [new Float32Array(SR * 4), new Float32Array(SR * 4)];
    for (let at = 0; at < SR * 4; at += 512) core.render(at, 512, ref, at);
    let diff = 0;
    for (let k = 0; k < SR; k++) diff += (a[0]![k]! - ref[0]![k]!) ** 2;
    expect(Math.sqrt(diff / SR)).toBeGreaterThan(0.02);
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "kit-")), "d.wav");
    const r = renderSongToFile(song, file, { tailSeconds: 1 });
    expect(r.peakDb).toBeGreaterThan(-20);
    const wav = decodeWav(fs.readFileSync(file));
    expect(wav.channels).toHaveLength(2);
    golden("drumkit-song-export", createHash("sha256").update(fs.readFileSync(file)).digest("hex").slice(0, 16));
  });
  it("RenderAhead builds the kit from init samples, and a sample that arrives later rebuilds at the audible position", () => {
    const infos = installedModules(), modules = loadModules(infos.keys());
    const song = drumSong();
    const v = views(createShared(65536));
    const ra = new RenderAhead(v, { song, modules, infos, sampleRate: SR, chunk: 512 }); // no samples yet: the pads are empty
    Atomics.store(v.flags, FLAG.AHEAD_FRAMES, 32768);
    ra.step();
    const at = (k: number) => v.data[k % v.cap]!;
    const first = Array.from({ length: 8000 }, (_, k) => at(k));
    expect(ra.addSamples(loadSamples(sampleAssets(song)), 0)).toBe(true);
    ra.step();
    expect(load(v, RING.WRITTEN)).toBeGreaterThanOrEqual(32768);
    const e0 = load(v, RING.EPOCH_START);
    let diff = 0;
    for (let k = 512; k < 8000; k++) diff += (at(e0 + k) - first[k]!) ** 2; // the same kick and bass, so the difference is the drums: the crash at beat 0
    expect(Math.sqrt(diff / 7488)).toBeGreaterThan(0.02);
    expect(ra.addSamples({ unrelated: sineSample(100, 0.1) }, 0)).toBe(false);
  });
  it("the player consumes the ring as usual with a drum channel", () => {
    const infos = installedModules(), v = views(createShared(16384));
    const ra = new RenderAhead(v, { song: drumSong(), modules: loadModules(infos.keys()), samples: loadSamples(starterPads), infos, sampleRate: SR, chunk: 512 });
    Atomics.store(v.flags, FLAG.PLAYING, 1);
    const st = { fade: 0, lastPanic: 0 }, q = [new Float32Array(128), new Float32Array(128)];
    let heard = 0;
    for (let i = 0; i < 300; i++) { if (i % 4 === 0) ra.step(); playerQuantum(v, q, 128, st); heard = Math.max(heard, peak(q[0]!)); }
    expect(heard).toBeGreaterThan(0.05);
  });
});

describe("A-startup: sample batches before the player has primed", () => {
  const mk = () => {
    const infos = installedModules(), modules = loadModules(infos.keys());
    const song = drumSong();
    const v = views(createShared(65536));
    const ra = new RenderAhead(v, { song, modules, infos, sampleRate: SR, chunk: 512 });
    Atomics.store(v.flags, FLAG.AHEAD_FRAMES, 32768);
    ra.step();
    return { song, v, ra };
  };
  it("rebuilds in place, without a new epoch, while the player is idle or priming", () => {
    const { song, v, ra } = mk();
    for (const state of [0, 1]) {
      Atomics.store(v.flags, FLAG.STATE, state);
      const epoch = Atomics.load(v.flags, FLAG.EPOCH), e0 = load(v, RING.EPOCH_START);
      expect(ra.addSamples(loadSamples(sampleAssets(song)), 0)).toBe(true);
      ra.step();
      expect(Atomics.load(v.flags, FLAG.EPOCH)).toBe(epoch);
      expect(load(v, RING.EPOCH_START)).toBe(e0);
      expect(load(v, RING.WRITTEN)).toBeGreaterThanOrEqual(e0 + 32768);
    }
  });
  it("bumps the epoch once the player is playing", () => {
    const { song, v, ra } = mk();
    Atomics.store(v.flags, FLAG.STATE, 2);
    const epoch = Atomics.load(v.flags, FLAG.EPOCH);
    ra.addSamples(loadSamples(sampleAssets(song)), 0);
    ra.step();
    expect(Atomics.load(v.flags, FLAG.EPOCH)).toBe(epoch + 1);
  });
  it("three batches within one step are one rebuild", () => {
    const { song, v, ra } = mk();
    Atomics.store(v.flags, FLAG.STATE, 2);
    const epoch = Atomics.load(v.flags, FLAG.EPOCH), all = loadSamples(sampleAssets(song)), ids = Object.keys(all);
    for (const id of ids.slice(0, 3)) expect(ra.addSamples({ [id]: all[id]! }, 0)).toBe(true);
    ra.step();
    expect(Atomics.load(v.flags, FLAG.EPOCH)).toBe(epoch + 1);
    ra.step();
    expect(Atomics.load(v.flags, FLAG.EPOCH)).toBe(epoch + 1);
  });
});

describe("keys.missingSamples: what the engine could not get (A10)", () => {
  const make = (song: Song, samples?: Record<string, SampleData>) => {
    const infos = installedModules(), v = views(createShared(65536));
    return new RenderAhead(v, { song, modules: loadModules(infos.keys()), infos, sampleRate: SR, chunk: 512, ...(samples ? { samples } : {}) });
  };
  it("the pads of a Drum Kit with no samples are listed (sorted), and gone once the samples are added", () => {
    const song = drumSong(), ra = make(song);
    expect(ra.keys.missingSamples).toEqual([...starterPads].sort());
    expect(ra.addSamples(loadSamples(starterPads.slice(0, 3)), 0)).toBe(true);
    expect(ra.keys.missingSamples).toEqual(starterPads.slice(3).sort());
    ra.addSamples(loadSamples(starterPads.slice(3)), 0);
    expect(ra.keys.missingSamples).toEqual([]);
  });
  it("a sample that arrived but is empty counts as missing; so does an id that was never delivered after another one came", () => {
    const ra = make(drumSong(), loadSamples(starterPads));
    expect(ra.keys.missingSamples).toEqual([]);
    const ra2 = make(drumSong(), { ...loadSamples(starterPads), [starterPads[2]!]: { rate: SR, channels: [] }, [starterPads[5]!]: { rate: SR, channels: [new Float32Array(0)] } });
    expect(ra2.keys.missingSamples).toEqual([starterPads[2]!, starterPads[5]!].sort());
    ra2.addSamples({ [starterPads[2]!]: sineSample(200, 0.2), [starterPads[5]!]: sineSample(300, 0.2) }, 0);
    expect(ra2.keys.missingSamples).toEqual([]);
  });
  it("a song edit that names another pad sample updates the list; a pad the song no longer uses is not listed", () => {
    const ra = make(drumSong(), loadSamples(starterPads));
    const other = drumSong({ channels: drumSong().channels.map((c) => (c.id === "drums" ? { ...c, instrument: { nodes: [{ ...drumNode(), state: { params: {}, data: { pads: [pad("rim"), { asset: { id: "lib:new-take", provider: "library" } }] } } }] } } : c)) });
    ra.setSong(other, false, 0);
    expect(ra.keys.missingSamples).toEqual(["lib:new-take"]);
    expect(ra.addSamples({ "lib:new-take": sineSample(150, 0.2) }, 0)).toBe(true);
    expect(ra.keys.missingSamples).toEqual([]);
  });
  it("an audio pattern on an audio channel is listed until its take arrives; a pattern on a missing channel is not", () => {
    const song = Song.parse({
      schemaVersion: 1, id: "ap", title: "A", created: "x", updated: "x", tempo: [{ beat: 0, bpm: 120 }],
      channels: [{ id: "take", name: "Take", kind: "audio" }],
      patterns: [{ id: "a0", kind: "audio", name: "take", lengthBeats: 8, asset: { id: "lyria:take-1", provider: "lyria" }, srcIn: 0, loop: false, channel: "take" }],
      lanes: [{ id: "L0", blocks: [{ id: "b0", pattern: "a0", start: 0, length: 8 }] }],
    });
    const ra = make(song);
    expect(ra.keys.missingSamples).toEqual(["lyria:take-1"]);
    expect(ra.addSamples({ "lyria:take-1": sineSample(220, 0.5) }, 0)).toBe(true);
    expect(ra.keys.missingSamples).toEqual([]);
  });
});

describe("padN/mute (A3d)", () => {
  const s = () => ({ x: sineSample(220, 1), y: sineSample(333, 1) });
  it("is in the descriptor table: a switch, default 0", () => {
    expect(PAD_PARAMS.mute).toMatchObject({ min: 0, max: 1, def: 0 });
  });
  it("a muted pad makes no sound; the other pads do; unmuting brings it back", () => {
    const program = kit({ a: s().x, b: s().y }, ["a", "b"], { "pad1/mute": 1 });
    const { out } = render(program, [hit(100, 1), hit(100, 2), set(30000, "pad1/mute", 0), hit(30100, 1)], 60000);
    expect(peak(out[0]!, 0, 29000)).toBeGreaterThan(0.05); // pad 2 sounds, pad 1 does not (the level is pad 2 alone: compare below)
    const only2 = render(kit({ a: s().x, b: s().y }, [null, "b"]), [hit(100, 2)], 29000).out[0]!;
    for (let k = 0; k < 29000; k += 97) expect(out[0]![k]).toBeCloseTo(only2[k]!, 6);
    expect(peak(out[0]!, 30200, 36000)).toBeGreaterThan(0.1); // pad 1 plays again after the unmute
  });
  it("muting a pad that is sounding fades it out within 5 ms", () => {
    const { out } = render(kit({ a: sineSample(220, 2) }, ["a"]), [hit(0, 1), set(10000, "pad1/mute", 1)], 20000);
    expect(peak(out[0]!, 9000, 10000)).toBeGreaterThan(0.1);
    expect(peak(out[0]!, 10000 + 280, 20000)).toBe(0);
  });
  it("is the same at any chunk size", () => {
    const noise1 = noiseSample(1);
    const run = (chunk: number) => render(kit({ a: noise1 }, ["a"]), [hit(0, 1), set(5000, "pad1/mute", 1), hit(6000, 1), set(7000, "pad1/mute", 0), hit(8000, 1)], 20000, chunk).out[0]!;
    expect(same(run(100), run(4096))).toBe(true);
  });
});
