// Task A3a: Kick v2 and Psy Bass v2. Goldens, no jump while a control moves, exact bypass of drive and
// clip, resonance compensation, slide (engine core and song events), and the kick against the bass.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { EngineCore, psyPattern, Song, type EngineEvent, type Program } from "../src/index.ts";
import { compileSong } from "../src/engine/compile.ts";
import { songEvents } from "../src/engine/events.ts";
import { installedModules, loadModules } from "../src/node/index.ts";

const SR = 48000;
const hash = (x: Float32Array) => createHash("sha256").update(Buffer.from(x.buffer, x.byteOffset, x.byteLength)).digest("hex").slice(0, 16);
const rmsOf = (x: Float32Array, from: number, to: number) => Math.sqrt(x.subarray(from, to).reduce((s, v) => s + v * v, 0) / (to - from));
const db = (x: number) => 20 * Math.log10(x);

function run(type: string, params: Record<string, number>, events: EngineEvent[], frames: number, voices = 1): Float32Array {
  const p: Program = { modules: loadModules([type]), buffers: 1, output: 0, units: [{ kind: "instrument", key: "i", type, voices, out: 0 }], params: { i: params } };
  const core = new EngineCore(p, SR);
  core.push(events);
  const out = [new Float32Array(frames), new Float32Array(frames)];
  for (let at = 0; at < frames; at += 512) core.render(at, Math.min(512, frames - at), out, at);
  return out[0]!;
}
const note = (n: number, on = 0, off?: number, extra: Partial<EngineEvent> = {}): EngineEvent[] => [
  { frame: on, key: "i", midi: [0x90, n, 110], ...extra }, ...(off === undefined ? [] : [{ frame: off, key: "i", midi: [0x80, n, 0] }]),
];

// ---------- goldens ----------
const goldenFile = path.join(path.dirname(fileURLToPath(import.meta.url)), "goldens.json");
function golden(name: string, h: string) {
  const goldens = fs.existsSync(goldenFile) ? JSON.parse(fs.readFileSync(goldenFile, "utf8")) : {};
  if (process.env.UPDATE_GOLDENS || !goldens[name]) {
    goldens[name] = h;
    fs.writeFileSync(goldenFile, JSON.stringify(goldens, null, 2) + "\n");
  }
  expect(h).toBe(goldens[name]);
}

describe("goldens", () => {
  it("Kick v2: four kicks with the default parameters and with hold, clip and click tone set", () => {
    const ev: EngineEvent[] = [0, 1, 2, 3].flatMap((k) => note(36, Math.round(k * 0.4138 * SR), Math.round((k * 0.4138 + 0.1) * SR)));
    golden("kick-v2-default", hash(run("kick", {}, ev, SR * 2, 2)));
    golden("kick-v2-shaped", hash(run("kick", { hold: 0.04, clip: 0.8, click_tone: 6000, drive: 4, tune: 62 }, ev, SR * 2, 2)));
  });
  it("Psy Bass v2: a rolling pattern with defaults, and with sub, drive, hold and pulse width", () => {
    const p = psyPattern({ idPrefix: "g", bars: 1 });
    const fpb = (60 / 145) * SR;
    const ev = p.bass.flatMap((n) => note(n.pitch, Math.round(n.start * fpb), Math.round((n.start + n.duration) * fpb)));
    golden("psybass-v2-default", hash(run("psybass", {}, ev, SR * 2, 4)));
    golden("psybass-v2-shaped", hash(run("psybass", { sub: 0.6, drive: 0.5, hold: 0.03, pulse_width: 0.25, wave: 0.5, fenv_hold: 0.02 }, ev, SR * 2, 4)));
  });
});

// ---------- no jump ----------
const WINDOW = 64, CLICK_LIMIT = 2; // as in smoothing.test.ts
const maxJump = (x: Float32Array, from: number, n = WINDOW) => { let m = 0; for (let k = from; k < from + n; k++) m = Math.max(m, Math.abs(x[k]! - x[k - 1]!)); return m; };
const peakAt = (x: Float32Array, from: number, span: number) => { let b = from; for (let k = from; k < from + span; k++) if (Math.abs(x[k]!) > Math.abs(x[b]!)) b = k; return b; };

describe("moving a control during a note does not step", () => {
  const bass = { cutoff: 40, env_amount: 0, reso: 0 };
  const cases: { name: string; type: string; note: number; base: Record<string, number>; param: string; to: number; at: number; off: number }[] = [
    { name: "bass hold, shortened during the hold", type: "psybass", note: 31, base: { ...bass, hold: 0.2, decay: 0.3, sustain: 0.2 }, param: "hold", to: 0.01, at: 3000, off: 40000 },
    { name: "bass hold, made longer during the decay", type: "psybass", note: 31, base: { ...bass, hold: 0, decay: 0.3, sustain: 0.2 }, param: "hold", to: 0.5, at: 6000, off: 40000 },
    { name: "bass attack", type: "psybass", note: 31, base: { ...bass, sustain: 1, attack: 0.005 }, param: "attack", to: 0.5, at: 3000, off: 40000 },
    { name: "bass decay", type: "psybass", note: 31, base: { ...bass, decay: 1, sustain: 0.1 }, param: "decay", to: 0.05, at: 3000, off: 40000 },
    { name: "bass release", type: "psybass", note: 31, base: { ...bass, sustain: 1, release: 0.05 }, param: "release", to: 2, at: 3300, off: 3000 },
    { name: "bass filter envelope hold", type: "psybass", note: 31, base: { cutoff: 40, env_amount: 800, reso: 0, sustain: 1, fenv_hold: 0.2 }, param: "fenv_hold", to: 0, at: 3000, off: 40000 },
    { name: "bass drive", type: "psybass", note: 31, base: { ...bass, sustain: 1 }, param: "drive", to: 1, at: 3000, off: 40000 },
    { name: "bass sub level", type: "psybass", note: 31, base: { ...bass, sustain: 1 }, param: "sub", to: 0.5, at: 3000, off: 40000 },
    { name: "bass pulse width", type: "psybass", note: 31, base: { ...bass, sustain: 1, wave: 1 }, param: "pulse_width", to: 0.15, at: 3000, off: 40000 },
    { name: "kick hold", type: "kick", note: 36, base: { decay: 0.5, hold: 0.1 }, param: "hold", to: 0, at: 3000, off: 40000 },
    { name: "kick clip", type: "kick", note: 36, base: { decay: 2 }, param: "clip", to: 1, at: 3000, off: 40000 },
    { name: "kick drive", type: "kick", note: 36, base: { decay: 2 }, param: "drive", to: 10, at: 3000, off: 40000 },
    { name: "kick click tone (during the click and after)", type: "kick", note: 36, base: { decay: 2, click: 1 }, param: "click_tone", to: 7000, at: 100, off: 40000 },
    { name: "kick click tone, after the click", type: "kick", note: 36, base: { decay: 2 }, param: "click_tone", to: 7000, at: 3000, off: 40000 },
  ];
  for (const c of cases) {
    it(c.name, () => {
      const frames = c.at + 6000;
      const ref = run(c.type, c.base, note(c.note, 0, c.off), frames);
      const step = peakAt(ref, c.at, 900);
      const stepped = run(c.type, c.base, note(c.note, 0, c.off).concat([{ frame: step, key: "i", param: c.param, value: c.to }]), frames);
      let steepest = 0;
      for (let k = Math.max(1, step - 1200); k < step + 1200; k++) steepest = Math.max(steepest, Math.abs(ref[k]! - ref[k - 1]!));
      expect(steepest).toBeGreaterThan(0);
      expect(maxJump(stepped, step) / steepest).toBeLessThan(CLICK_LIMIT);
    });
  }
});

// ---------- bypass ----------
describe("drive 0 and clip 0 leave the level alone", () => {
  it("bass: drive 0 is within 0.1 dB of a tiny drive (the stage adds nothing)", () => {
    const p = { cutoff: 300, sustain: 1, sub: 0.3 };
    const a = run("psybass", { ...p, drive: 0 }, note(31), 12000), b = run("psybass", { ...p, drive: 0.01 }, note(31), 12000);
    expect(Math.abs(db(rmsOf(a, 6000, 12000) / rmsOf(b, 6000, 12000)))).toBeLessThan(0.1);
    expect(Math.abs(db(rmsOf(run("psybass", { ...p, drive: 1 }, note(31), 12000), 6000, 12000) / rmsOf(a, 6000, 12000)))).toBeGreaterThan(0.5); // and a full drive is audible
  });
  it("bass: drive 1 does not raise the peak", () => {
    const p = { cutoff: 300, sustain: 1 };
    const pk = (x: Float32Array) => Math.max(...x.subarray(6000).map(Math.abs));
    expect(pk(run("psybass", { ...p, drive: 1 }, note(31), 12000))).toBeLessThanOrEqual(pk(run("psybass", { ...p, drive: 0 }, note(31), 12000)) * 1.001);
  });
  it("kick: clip 0 is within 0.1 dB of a tiny clip, and a full clip does not raise the peak", () => {
    const ev = note(36, 0, 20000), frames = 12000;
    const a = run("kick", { clip: 0 }, ev, frames), b = run("kick", { clip: 0.01 }, ev, frames), c = run("kick", { clip: 1 }, ev, frames);
    expect(Math.abs(db(rmsOf(a, 0, 6000) / rmsOf(b, 0, 6000)))).toBeLessThan(0.1);
    expect(Math.max(...c.map(Math.abs))).toBeLessThanOrEqual(Math.max(...a.map(Math.abs)) * 1.001);
    expect(db(rmsOf(c, 0, 6000) / rmsOf(a, 0, 6000))).toBeGreaterThan(1); // more punch
  });
});

// ---------- resonance compensation ----------
describe("resonance gain compensation", () => {
  it("the RMS of a held saw at cutoff 300 stays within 2 dB over the whole reso range (G1 and G2)", () => {
    for (const n of [31, 43]) {
      const at = (reso: number) => { const x = run("psybass", { cutoff: 300, reso, env_amount: 0, sustain: 1 }, note(n), SR / 2); return rmsOf(x, SR / 5, SR / 2); };
      const ref = at(0);
      for (const reso of [0.2, 0.35, 0.5, 0.65, 0.8, 0.9, 0.95]) expect(Math.abs(db(at(reso) / ref)), `note ${n} reso ${reso}`).toBeLessThan(2);
    }
  });
});

// ---------- slide ----------
/** Frequency (Hz) of a near-sine from rising zero crossings in [from, to). */
function freqOf(x: Float32Array, from: number, to: number): number {
  const z: number[] = [];
  for (let k = from + 1; k < to; k++) if (x[k - 1]! < 0 && x[k]! >= 0) z.push(k - x[k]! / (x[k]! - x[k - 1]!));
  return z.length < 2 ? NaN : (z.length - 1) * SR / (z[z.length - 1]! - z[0]!);
}
describe("slide", () => {
  const p = { cutoff: 2000, reso: 0, env_amount: 0, wave: 0, attack: 0.3, sustain: 1, slide_time: 0.06, release: 0.05 };
  const first = 31, next = 43, at = 30000, end = 60000, frames = 66000;
  it("a slid note does not restart the envelope, and the pitch reaches the target within the slide time", () => {
    const x = run("psybass", p, [...note(first, 0), ...note(next, at, end, { slide: true }), { frame: end - 1, key: "i", midi: [0x80, first, 0] }].sort((a, b) => a.frame - b.frame), frames, 2);
    const before = rmsOf(x, at - 2400, at), after = rmsOf(x, at + 100, at + 2500);
    expect(Math.abs(db(after / before))).toBeLessThan(2.5); // with a restart the 0.3 s attack would drop it by 20 dB or more
    const f1 = 440 * 2 ** ((first - 69) / 12), f2 = 440 * 2 ** ((next - 69) / 12);
    expect(Math.abs(1200 * Math.log2(freqOf(x, at - 9600, at) / f1))).toBeLessThan(25);
    expect(freqOf(x, at + 200, at + 2000)).toBeLessThan(f2 * 0.97); // 4 to 40 ms in: still on its way
    const done = at + Math.round(0.06 * SR);
    expect(Math.abs(1200 * Math.log2(freqOf(x, done + 200, done + 6000) / f2))).toBeLessThan(25);
    // The slid note ends with its own note-off, and the voice released.
    expect(rmsOf(x, end + 3000, frames)).toBeLessThan(1e-4);
  });
  it("an unslid note (an overlap without the flag) starts a new voice and a new envelope; a slid note with no held voice is an ordinary note", () => {
    const plain = run("psybass", p, [...note(first, 0, at), ...note(next, at, end)], frames, 2);
    expect(db(rmsOf(plain, at + 1500, at + 2500) / rmsOf(plain, at - 2400, at))).toBeLessThan(-6);
    const lone = run("psybass", p, note(next, 0, 20000, { slide: true }), 24000, 2);
    const ordinary = run("psybass", p, note(next, 0, 20000), 24000, 2);
    expect(hash(lone)).toBe(hash(ordinary));
  });
  it("Note.slide in a song: the slid note carries the flag, the note before it sends no note-off, and a gap over a 16th breaks the slide", () => {
    const n = (id: string, start: number, pitch: number, slide = false) => ({ id, pitch, start, duration: 0.2, velocity: 0.8, slide });
    const song = Song.parse({
      schemaVersion: 1, id: "s", title: "Slide", created: "x", updated: "x", tempo: [{ beat: 0, bpm: 145 }],
      channels: [{ id: "bass", name: "Bass", kind: "instrument", instrument: { nodes: [{ id: "inst", module: { id: "psybass", version: "0.2.0" } }] } }],
      patterns: [{ id: "p", kind: "midi", name: "P", lengthBeats: 4, notes: { bass: [n("a", 0, 31), n("b", 0.25, 43, true), n("c", 0.5, 31), n("d", 1.5, 43, true)] } }],
      lanes: [{ id: "L", blocks: [{ id: "blk", pattern: "p", start: 0, length: 4 }] }],
    });
    const compiled = compileSong(song, installedModules());
    const ev = songEvents(song, compiled, 0, 4, SR).filter((e) => e.midi); // the tempo events (bpm to the bass) are not notes
    const ons = ev.filter((e) => e.midi![0] === 0x90), offs = ev.filter((e) => e.midi![0] === 0x80);
    expect(ons.map((e) => !!e.slide)).toEqual([false, true, false, false]); // d is 0.8 beat after c ended: too far
    expect(offs).toHaveLength(3); // a's off is not sent; b, c, d end normally
    expect(ons.filter((e) => e.slide)).toHaveLength(1);
    // windows agree: the same result when the song is asked for in two halves
    const halves = [...songEvents(song, compiled, 0, 0.3, SR), ...songEvents(song, compiled, 0.3, 4, SR)].filter((e) => e.midi);
    expect(halves.filter((e) => e.midi![0] === 0x80)).toHaveLength(3);
  });
});

// ---------- kick against the bass ----------
describe("the new default kick is out of the way of the first bass 16th", () => {
  it("its level at 103 ms (145 BPM) is at least 10 dB under the old default's", () => {
    const at = Math.round((60 / 145 / 4) * SR);
    const level = (params: Record<string, number>) => { const x = run("kick", params, note(36, 0, 6000), SR / 2, 2); return rmsOf(x, at, at + 480); };
    const old = level({ decay: 0.32, tune: 48, clip: 0 }), now = level({});
    expect(db(now / old)).toBeLessThan(-10);
  });
});
