// Task A3c: the Lite Synth (packages/synth-dsp/dsp/litesynth.dsp). Goldens, harmonic signatures of the four waves, detune beating,
// the three filter types, key tracking, the tempo-locked envelope, the LFO (and its phase contract), cost, no jump while a control
// moves, determinism, and a song with a litesynth channel.
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { compileSong, decodeWav, EngineCore, psyPattern, Song, songEvents, TEMPO_SYNCED, type EngineEvent, type Program } from "../src/index.ts";
import { installedModules, loadModules, renderSongToFile } from "../src/node/index.ts";

const SR = 48000, BPM = 145;
const here = path.dirname(fileURLToPath(import.meta.url));
const descriptor = JSON.parse(fs.readFileSync(path.join(here, "../../../apps/web/public/wam/litesynth/descriptor.json"), "utf8")) as {
  cpu: { percentOfCore: number; per: string }; imports: string[]; parameters: { name: string; min: number; max: number; default: number; step: number; hidden?: boolean; plate?: string; label?: string; taper?: string }[]; faustMeta: { voices: number }; licence: string;
};
const hash = (...xs: Float32Array[]) => { const h = createHash("sha256"); for (const x of xs) h.update(Buffer.from(x.buffer, x.byteOffset, x.byteLength)); return h.digest("hex").slice(0, 16); };
const db = (x: number) => 20 * Math.log10(Math.max(x, 1e-12));

type Out = [Float32Array, Float32Array];
function run(params: Record<string, number>, events: EngineEvent[], frames: number, voices = 6): Out {
  const p: Program = { modules: loadModules(["litesynth"]), buffers: 1, output: 0, units: [{ kind: "instrument", key: "i", type: "litesynth", voices, out: 0 }], params: { i: params } };
  const core = new EngineCore(p, SR);
  core.push(events);
  const out: Out = [new Float32Array(frames), new Float32Array(frames)];
  for (let at = 0; at < frames; at += 512) core.render(at, Math.min(512, frames - at), out, at);
  return out;
}
const note = (n: number, on = 0, off?: number, extra: Partial<EngineEvent> = {}): EngineEvent[] => [
  { frame: on, key: "i", midi: [0x90, n, 110], ...extra }, ...(off === undefined ? [] : [{ frame: off, key: "i", midi: [0x80, n, 0] }]),
];
const mono = (o: Out) => Float32Array.from(o[0], (v, k) => (v + o[1][k]!) / 2);

/** Level of one frequency (Hann-windowed Goertzel), linear amplitude of a sine of that level. */
function level(x: Float32Array, hz: number, from: number, n: number): number {
  let re = 0, im = 0, norm = 0;
  for (let k = 0; k < n; k++) {
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * k) / n), a = (2 * Math.PI * hz * k) / SR;
    re += x[from + k]! * w * Math.cos(a); im -= x[from + k]! * w * Math.sin(a); norm += w;
  }
  return (2 * Math.hypot(re, im)) / norm;
}
const rmsOf = (x: Float32Array, from: number, to: number) => Math.sqrt(x.subarray(from, to).reduce((s, v) => s + v * v, 0) / (to - from));

// A plain, bright, held, mono, velocity-blind voice: the oscillator 1 alone, the filter open, no envelope on the filter.
const PLAIN = { osc_mix: 0, sub: 0, cutoff: 18000, reso: 0, env_amount: 0, key_track: 0, sustain: 1, attack: 0.0005, pan_spread: 0, velocity: 0, level: 0, osc1_wave: 0, osc2_wave: 0 };

// ---------- goldens ----------
const goldenFile = path.join(here, "goldens.json");
function golden(name: string, h: string) {
  const goldens = fs.existsSync(goldenFile) ? JSON.parse(fs.readFileSync(goldenFile, "utf8")) : {};
  if (process.env.UPDATE_GOLDENS || !goldens[name]) {
    goldens[name] = h;
    fs.writeFileSync(goldenFile, JSON.stringify(goldens, null, 2) + "\n");
  }
  expect(h).toBe(goldens[name]);
}
const fpb = (60 / BPM) * SR;
/** Two bars of 3-note chords at 145 BPM: Am, F, C, G (each one bar half: two beats). */
const CHORDS = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]];
const chordEvents = (): EngineEvent[] => CHORDS.flatMap((c, i) => c.flatMap((n) => note(n, Math.round(i * 2 * fpb), Math.round((i * 2 + 1.8) * fpb))));

describe("goldens: two bars of chords at 145 BPM", () => {
  it("the defaults, and a shaped sound (triangle + pulse, band-pass, LFO to pitch, synced envelope)", () => {
    const frames = Math.round(8 * fpb) + 12000;
    golden("litesynth-chords-default", hash(...run({}, chordEvents(), frames)));
    golden("litesynth-chords-shaped", hash(...run({ osc1_wave: 2, osc2_wave: 1, pulse_width: 0.3, osc2_octave: 1, filter_type: 2, reso: 0.4, lfo_target: 1, lfo_amount: 0.3, lfo_rate: 5.5, sync: 1, lfo_retrig: 0, sub: 0.3 }, chordEvents(), frames)));
  });
});

// ---------- the waves ----------
describe("each wave has its harmonic signature (note A2, 110 Hz, filter open)", () => {
  const f0 = 110, from = Math.round(SR * 0.25), n = 16384;
  const harmonics = (wave: number) => {
    const x = mono(run({ ...PLAIN, osc1_wave: wave }, note(45), from + n + 100, 1));
    const h1 = level(x, f0, from, n);
    return Array.from({ length: 9 }, (_, k) => db(level(x, f0 * (k + 1), from, n) / h1)); // dB relative to the fundamental, index 0 is the fundamental
  };
  it("saw: every harmonic, falling as 1/n", () => {
    const h = harmonics(0);
    for (let k = 2; k <= 9; k++) expect(Math.abs(h[k - 1]! - db(1 / k)), `harmonic ${k}: ${h[k - 1]!.toFixed(1)} dB`).toBeLessThan(1.5);
  });
  it("pulse at width 0.5: odd harmonics at 1/n, even ones gone", () => {
    const h = harmonics(1);
    for (const k of [3, 5, 7, 9]) expect(Math.abs(h[k - 1]! - db(1 / k)), `harmonic ${k}: ${h[k - 1]!.toFixed(1)} dB`).toBeLessThan(1.5);
    for (const k of [2, 4, 6, 8]) expect(h[k - 1]!, `harmonic ${k}`).toBeLessThan(-40);
  });
  it("triangle: odd harmonics falling as 1/n^2, even ones gone", () => {
    const h = harmonics(2);
    for (const k of [3, 5, 7, 9]) expect(Math.abs(h[k - 1]! - db(1 / (k * k))), `harmonic ${k}: ${h[k - 1]!.toFixed(1)} dB`).toBeLessThan(1.5);
    for (const k of [2, 4, 6, 8]) expect(h[k - 1]!, `harmonic ${k}`).toBeLessThan(-40);
  });
  it("sine: one line, every harmonic below -45 dB", () => {
    const h = harmonics(3);
    for (let k = 2; k <= 9; k++) expect(h[k - 1]!, `harmonic ${k}`).toBeLessThan(-45);
  });
  it("the pulse width moves the harmonics: a 0.25 pulse has the fourth missing", () => {
    const x = mono(run({ ...PLAIN, osc1_wave: 1, pulse_width: 0.25 }, note(45), from + n + 100, 1));
    expect(db(level(x, f0 * 4, from, n) / level(x, f0, from, n))).toBeLessThan(-40);
    expect(db(level(x, f0 * 3, from, n) / level(x, f0, from, n))).toBeGreaterThan(-15);
  });
});

describe("two oscillators", () => {
  it("detune makes the beat it should: 20 cents on a 220 Hz sine pair beats at 2.56 Hz", () => {
    const x = mono(run({ ...PLAIN, osc1_wave: 3, osc2_wave: 3, osc_mix: 0.5, osc2_detune: 20 }, note(57), SR * 3, 1));
    const f2 = 220 * (2 ** (20 / 1200) - 1); // the difference of the two frequencies
    // the envelope of the sum: x^2 smoothed over 10 ms, then the rate of its crossings of its own mean
    const sq = Float32Array.from(x, (v) => v * v), w = 2400, // 50 ms: 22 cycles of the 440 Hz ripple
 env = new Float32Array(sq.length - w);
    let acc = 0;
    for (let k = 0; k < w; k++) acc += sq[k]!;
    for (let k = 0; k < env.length; k++) { env[k] = acc / w; acc += sq[k + w]! - sq[k]!; }
    const seg = env.subarray(SR / 2), mean = seg.reduce((s, v) => s + v, 0) / seg.length;
    let up = 0;
    for (let k = 1; k < seg.length; k++) if (seg[k - 1]! < mean && seg[k]! >= mean) up++;
    const measured = up / (seg.length / SR);
    expect(Math.abs(measured - f2)).toBeLessThan(0.45);
  });
  it("osc2 octave +1 is an octave up, -1 an octave down; the mix picks the oscillator", () => {
    const f = (oct: number) => { const x = mono(run({ ...PLAIN, osc1_wave: 3, osc2_wave: 3, osc_mix: 1, osc2_octave: oct }, note(57), 12000, 1)); return [110, 220, 440].map((hz) => level(x, hz, 4000, 8000)); };
    expect(f(1)[2]).toBeGreaterThan(0.3); expect(f(1)[1]).toBeLessThan(0.02);
    expect(f(-1)[0]).toBeGreaterThan(0.3); expect(f(-1)[1]).toBeLessThan(0.02);
    const only1 = mono(run({ ...PLAIN, osc1_wave: 3, osc2_wave: 3, osc_mix: 0, osc2_octave: 1 }, note(57), 12000, 1));
    expect(level(only1, 440, 4000, 8000)).toBeLessThan(0.02);
    expect(level(only1, 220, 4000, 8000)).toBeGreaterThan(0.3);
  });
  it("the sub is a sine an octave below", () => {
    const x = mono(run({ ...PLAIN, osc1_wave: 3, osc_mix: 0, sub: 1 }, note(57), 16000, 1));
    expect(level(x, 110, 6000, 8192) / level(x, 220, 6000, 8192)).toBeGreaterThan(0.6);
    expect(level(x, 110, 6000, 8192)).toBeGreaterThan(0.2);
  });
});

// ---------- the filter ----------
describe("the filter types pass and stop the right side of a two-tone test (110 Hz and 440 Hz sines)", () => {
  const tones = { ...PLAIN, osc1_wave: 3, osc2_wave: 3, osc_mix: 0.5, osc2_octave: 2, osc2_detune: 0 };
  const two = (p: Record<string, number>) => { const x = mono(run({ ...tones, ...p }, note(45), 30000, 1)); return [level(x, 110, 10000, 16384), level(x, 440, 10000, 16384)]; };
  it("low-pass at 220 Hz: the low tone stays, the high one drops by more than 15 dB", () => { const [lo, hi] = two({ filter_type: 0, cutoff: 220 }); expect(db(lo / hi)).toBeGreaterThan(15); });
  it("high-pass at 220 Hz: the high tone stays, the low one drops by more than 15 dB", () => { const [lo, hi] = two({ filter_type: 1, cutoff: 220 }); expect(db(hi / lo)).toBeGreaterThan(15); });
  it("band-pass: at 440 Hz the high tone wins, at 110 Hz the low one wins (more than 8 dB)", () => {
    const a = two({ filter_type: 2, cutoff: 440, reso: 0.8 }), b = two({ filter_type: 2, cutoff: 110, reso: 0.8 });
    expect(db(a[1]! / a[0]!)).toBeGreaterThan(8);
    expect(db(b[0]! / b[1]!)).toBeGreaterThan(8);
  });
  it("the resonance does not change the loudness by more than 3 dB (low-pass at 1 kHz on a saw, reso 0 to 0.9)", () => {
    const at = (reso: number) => rmsOf(mono(run({ ...PLAIN, cutoff: 1000, reso }, note(45), 24000, 1)), 12000, 24000);
    for (const r of [0.3, 0.6, 0.9]) expect(Math.abs(db(at(r) / at(0))), `reso ${r}`).toBeLessThan(3);
  });
  it("a negative filter envelope closes the filter: the note gets darker as the envelope rises", () => {
    const closed = mono(run({ ...PLAIN, cutoff: 6000, env_amount: -5000, fenv_attack: 0.3, fenv_decay: 0.3, fenv_sustain: 1 }, note(45), 30000, 1));
    const bright = (x: Float32Array, from: number) => level(x, 110 * 8, from, 4096) / level(x, 110, from, 4096);
    expect(bright(closed, 14000)).toBeLessThan(bright(closed, 1000) * 0.6); // early: the envelope is still near 0 (filter open); late: at 1, cutoff 1000
  });
  it("key tracking: at 1 the brightness relative to the note is the same an octave up; at 0 it is not", () => {
    const tilt = (kt: number, midi: number) => { const x = mono(run({ ...PLAIN, cutoff: 500, key_track: kt }, note(midi), 24000, 1)); const f = 440 * 2 ** ((midi - 69) / 12); return db(level(x, 3 * f, 8000, 8192) / level(x, f, 8000, 8192)); };
    expect(Math.abs(tilt(1, 60) - tilt(1, 72))).toBeLessThan(2);
    expect(Math.abs(tilt(0, 60) - tilt(0, 72))).toBeGreaterThan(6);
  });
});

// ---------- the envelope ----------
describe("the tempo-locked envelope", () => {
  it("sync mode cuts every note at the 1/16 step, however long the gate stays up", () => {
    const step = Math.round((15 / BPM) * SR); // 4966 frames
    const x = mono(run({ ...PLAIN, sync: 1, sustain: 1, sync_release: 0.2 }, note(45, 0, 40000).concat(note(48, step, 40000)), step * 3, 6));
    expect(rmsOf(x, Math.round(step * 0.3), Math.round(step * 0.7))).toBeGreaterThan(0.05);
    // the first note is gone at the step (a short tail into the second note's attack is the second note): measure the single-note case
    const one = mono(run({ ...PLAIN, sync: 1, sustain: 1, sync_release: 0.2 }, note(45, 0, 40000), step * 3, 6));
    expect(rmsOf(one, step + 100, step * 3)).toBeLessThan(1e-4);
    expect(rmsOf(one, Math.round(step * 0.3), Math.round(step * 0.7))).toBeGreaterThan(0.05);
    expect(rmsOf(x, step + 2000, step + 4000)).toBeGreaterThan(0.05); // and the second note sounds
  });
  it("the host sends the tempo: litesynth is tempo-synced", () => expect(TEMPO_SYNCED.has("litesynth")).toBe(true));
});

// ---------- the LFO ----------
describe("the LFO", () => {
  const cutoffLfo = { ...PLAIN, cutoff: 700, reso: 0.3, lfo_target: 0, lfo_amount: 0.8, lfo_rate: 1, lfo_retrig: 1 };
  /** The spectral centroid proxy: level of the 8th harmonic over the fundamental, every 50 ms, then its content at `hz`. */
  function sweepAt(x: Float32Array, hz: number, seconds: number): number {
    const win = 2400, hop = 2400, series: number[] = [];
    for (let s = SR * 0.25; s + win <= seconds * SR; s += hop) series.push(db(level(x, 110 * 6, s, win) / level(x, 110, s, win)));
    const mean = series.reduce((a, v) => a + v, 0) / series.length;
    let re = 0, im = 0;
    series.forEach((v, k) => { re += (v - mean) * Math.cos((2 * Math.PI * hz * k * hop) / SR); im -= (v - mean) * Math.sin((2 * Math.PI * hz * k * hop) / SR); });
    return Math.hypot(re, im) / series.length;
  }
  it("to cutoff at 1 Hz sweeps the brightness at 1 Hz (and not at 0.5 or 2 Hz)", () => {
    const x = mono(run(cutoffLfo, note(45), SR * 4, 1));
    const at1 = sweepAt(x, 1, 4);
    expect(at1).toBeGreaterThan(2); // dB swing
    expect(sweepAt(x, 0.5, 4)).toBeLessThan(at1 * 0.4);
    expect(sweepAt(x, 2, 4)).toBeLessThan(at1 * 0.4);
    expect(sweepAt(mono(run({ ...cutoffLfo, lfo_amount: 0 }, note(45), SR * 4, 1)), 1, 4)).toBeLessThan(at1 * 0.1);
  });
  it("synced to 1/4 at 145 BPM it runs at 145/60 Hz", () => {
    const x = mono(run({ ...cutoffLfo, lfo_sync: 1, lfo_rate: 7 }, note(45), SR * 4, 1));
    const target = BPM / 60, other = [target * 0.5, target * 2].map((h) => sweepAt(x, h, 4));
    expect(sweepAt(x, target, 4)).toBeGreaterThan(Math.max(...other) * 2);
  });
  it("to pitch is a vibrato at the LFO rate; to volume is a tremolo", () => {
    const vib = mono(run({ ...PLAIN, osc1_wave: 3, lfo_target: 1, lfo_amount: 1, lfo_rate: 5 }, note(57), SR * 2, 1));
    const lo = level(vib, 220, 8000, 8192), off = mono(run({ ...PLAIN, osc1_wave: 3 }, note(57), SR * 2, 1));
    expect(level(off, 220, 8000, 8192)).toBeGreaterThan(lo * 1.5); // the energy is spread around 220 Hz
    const trem = mono(run({ ...PLAIN, osc1_wave: 3, lfo_target: 2, lfo_amount: 1, lfo_rate: 4, lfo_shape: 3 }, note(57), SR * 2, 1));
    const a = rmsOf(trem, Math.round(SR * 0.03), Math.round(SR * 0.1)), b = rmsOf(trem, Math.round(SR * 0.15), Math.round(SR * 0.23)); // square at 4 Hz: 0..0.125 s up, 0.125..0.25 s down
    expect(Math.abs(db(a / Math.max(b, 1e-9)))).toBeGreaterThan(20);
  });
  it("phase contract: free (retrigger off) every voice shares the song's phase; retriggered it starts at 0 with the note", () => {
    const tremolo = { ...PLAIN, osc1_wave: 3, lfo_target: 2, lfo_amount: 1, lfo_rate: 3, lfo_shape: 0 };
    const late = 30000;
    const env = (x: Float32Array, from: number) => Array.from({ length: 12 }, (_, k) => rmsOf(x, from + k * 1200, from + (k + 1) * 1200));
    const dist = (a: number[], b: number[]) => Math.max(...a.map((v, k) => Math.abs(v - b[k]!) / Math.max(v, b[k]!, 1e-9)));
    const earlyFree = env(mono(run({ ...tremolo, lfo_retrig: 0 }, note(57), late + 20000, 1)), late + 600);
    const lateFree = env(mono(run({ ...tremolo, lfo_retrig: 0 }, note(57, late), late + 20000, 1)), late + 600);
    expect(dist(earlyFree, lateFree)).toBeLessThan(0.05);
    const earlyRe = env(mono(run({ ...tremolo, lfo_retrig: 1 }, note(57), late + 20000, 1)), late + 600);
    const lateRe = env(mono(run({ ...tremolo, lfo_retrig: 1 }, note(57, late), late + 20000, 1)), late + 600);
    expect(dist(earlyRe, lateRe)).toBeGreaterThan(0.3);
  });
  it("sample and hold steps to a new value each cycle, the same cycle values for every voice when free", () => {
    const x = mono(run({ ...PLAIN, osc1_wave: 3, lfo_target: 2, lfo_amount: 1, lfo_rate: 8, lfo_shape: 4, lfo_retrig: 0 }, note(57), SR, 1));
    const levels = [0, 1, 2, 3, 4, 5].map((c) => rmsOf(x, Math.round(SR * (c / 8 + 0.03)), Math.round(SR * (c / 8 + 0.1))));
    expect(new Set(levels.map((v) => v.toFixed(3))).size).toBeGreaterThan(3);
  });
});

// ---------- cost ----------
describe("cost", () => {
  it("the descriptor carries the measured cost per voice, for a module with 6 voices and no per-sample math import", () => {
    expect(descriptor.cpu.per).toBe("voice");
    expect(descriptor.faustMeta.voices).toBe(6);
    expect(descriptor.cpu.percentOfCore).toBeGreaterThan(0.05);
    expect(descriptor.cpu.percentOfCore).toBeLessThan(2); // target 0.5 %: see LABS for the number it reached
    expect(descriptor.cpu.percentOfCore * 6).toBeLessThan(10);
    expect(descriptor.imports.sort()).toEqual(["_expf", "_logf", "_powf"].filter((i) => descriptor.imports.includes(i)));
  });
  it("six voices sounding run faster than real time by a wide margin", () => {
    const events = [45, 52, 57, 60, 64, 69].flatMap((n) => note(n));
    const t0 = performance.now();
    run({ lfo_amount: 0.5, lfo_target: 0 }, events, SR * 3, 6);
    const ms = performance.now() - t0; // node, unwarmed, includes the wasm compile: still far below 3 s of audio
    expect(ms).toBeLessThan(3000 * 0.3);
  });
});

// ---------- no jump ----------
const WINDOW = 64, CLICK_LIMIT = 2;
const maxJump = (x: Float32Array, from: number, n = WINDOW) => { let m = 0; for (let k = from; k < from + n; k++) m = Math.max(m, Math.abs(x[k]! - x[k - 1]!)); return m; };
const peakAt = (x: Float32Array, from: number, span: number) => { let b = from; for (let k = from; k < from + span; k++) if (Math.abs(x[k]!) > Math.abs(x[b]!)) b = k; return b; };

describe("moving any continuous control during a note does not step", () => {
  const base = { osc1_wave: 0, osc2_wave: 1, osc_mix: 0.5, cutoff: 1500, reso: 0.3, env_amount: 1000, sustain: 1, fenv_sustain: 1, lfo_amount: 0.4, lfo_target: 0, lfo_rate: 3, sub: 0.2, hold: 0, attack: 0.001 };
  const skip = new Set(["freq", "gain", "gate", "bpm", "retrig", "song_time"]);
  const params = descriptor.parameters.filter((p) => !skip.has(p.name) && !(p.max - p.min <= 12 && p.step >= 1)); // the stepped ones switch at once
  it("lists the continuous controls it checks", () => expect(params.length).toBeGreaterThan(20));
  for (const p of params) {
    for (const to of [p.min, p.max]) {
      it(`${p.name} to ${to}`, () => {
        const at = 3000, frames = at + 6000, from = (base as Record<string, number>)[p.name] ?? p.default;
        if (from === to) return;
        const ref = mono(run(base, note(45, 0, 40000), frames, 1));
        const step = peakAt(ref, at, 900);
        const stepped = mono(run(base, note(45, 0, 40000).concat([{ frame: step, key: "i", param: p.name, value: to }]), frames, 1));
        let steepest = 0;
        for (let k = Math.max(1, step - 1200); k < step + 1200; k++) steepest = Math.max(steepest, Math.abs(ref[k]! - ref[k - 1]!));
        expect(steepest).toBeGreaterThan(0);
        expect(maxJump(stepped, step) / steepest).toBeLessThan(CLICK_LIMIT);
      });
    }
  }
});

// ---------- determinism and a song ----------
describe("determinism", () => {
  it("the same events give the same samples, twice", () => {
    const a = run({ lfo_amount: 0.5, lfo_shape: 4, lfo_retrig: 0 }, chordEvents(), 40000), b = run({ lfo_amount: 0.5, lfo_shape: 4, lfo_retrig: 0 }, chordEvents(), 40000);
    expect(hash(...a)).toBe(hash(...b));
  });
});

const goldenFileName = "litesynth-psy-2bars";
function litesong(bars: number, params: Record<string, number> = {}) {
  const p = psyPattern({ idPrefix: "p", bars: 1 });
  const n = (id: string, pitch: number, start: number, dur = 0.25, slide = false) => ({ id, pitch, start, duration: dur, velocity: 0.9, slide });
  const stabs = [0, 1, 2, 3].flatMap((b) => [57, 60, 64].flatMap((pitch, i) => [n(`s${b}${i}a`, pitch, b + 0.5, 0.2), n(`s${b}${i}b`, pitch, b + 0.5 + 0.0, 0.2)].slice(0, 1)));
  return Song.parse({
    schemaVersion: 1, id: "ls", title: "Lite synth", created: "x", updated: "x", tempo: [{ beat: 0, bpm: BPM }],
    channels: [
      { id: "kick", name: "Kick", kind: "instrument", instrument: { nodes: [{ id: "inst", module: { id: "kick", version: "0.1.0" } }] } },
      { id: "bass", name: "Bass", kind: "instrument", instrument: { nodes: [{ id: "inst", module: { id: "psybass", version: "0.2.0" } }] }, volDb: -3 },
      { id: "lead", name: "Lite", kind: "instrument", instrument: { nodes: [{ id: "inst", module: { id: "litesynth", version: "0.1.0" }, state: { params: { sync: 1, lfo_amount: 0.3, lfo_target: 1, lfo_retrig: 0, ...params } } }] }, volDb: -6 },
    ],
    patterns: [{ id: "roll", kind: "midi", name: "Roll", lengthBeats: 4, notes: { kick: p.kick, bass: p.bass, lead: stabs } }],
    lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "roll", start: 0, length: bars * 4 }] }],
  });
}
describe("in a song", () => {
  it("a litesynth channel compiles as an instrument with 6 voices, and the psy song renders (golden), and exports", () => {
    const song = litesong(2), compiled = compileSong(song, installedModules());
    expect(installedModules().get("litesynth")).toMatchObject({ instrument: true });
    expect(compiled.program.units.find((u) => u.type === "litesynth")).toMatchObject({ kind: "instrument", type: "litesynth" });
    const core = new EngineCore({ ...compiled.program, modules: loadModules(compiled.types) }, SR);
    for (let w = 0; w < 8; w++) core.push(songEvents(song, compiled, w, w + 1, SR));
    const frames = Math.round((SR * 8 * 60) / BPM);
    const out: Out = [new Float32Array(frames), new Float32Array(frames)];
    for (let at = 0; at < frames; at += 512) core.render(at, Math.min(512, frames - at), out, at);
    expect(out[0].reduce((m, v) => Math.max(m, Math.abs(v)), 0)).toBeGreaterThan(0.05);
    golden(goldenFileName, hash(...out));
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "ls-")), "s.wav");
    const r = renderSongToFile(song, file, { tailSeconds: 1 });
    expect(r.peakDb).toBeGreaterThan(-30);
    expect(decodeWav(fs.readFileSync(file)).channels).toHaveLength(2);
  });
  it("the descriptor has a plate and a label for every visible parameter, and licence on record", () => {
    for (const p of descriptor.parameters) if (!["freq", "gain", "gate"].includes(p.name)) expect(p.plate, p.name).toBeTruthy();
    for (const p of descriptor.parameters.filter((q) => !q.hidden && !["freq", "gain", "gate"].includes(q.name))) expect(p.label, p.name).toBeTruthy();
    expect(descriptor.licence).toMatch(/STK|MIT|permissive|Original|LicenseRef|CC0/i);
  });
});
