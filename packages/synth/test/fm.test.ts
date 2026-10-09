// The FM synth (packages/synth-dsp/dsp/fm.dsp, fm.lib). Structural checks against the real module: the four waves, the operator ratios, the routing
// knobs, the envelopes, the pitch envelope, mono glide, unison, key scaling and the anti-alias limit, the LFO, cost, determinism, chunk-size
// independence (live and offline render the same samples), and a song with an fm channel. No measured number is pinned.
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { compileSong, decodeWav, EngineCore, psyPattern, Song, songEvents, type EngineEvent, type Program } from "../src/index.ts";
import { installedModules, loadModules, renderSongToFile } from "../src/node/index.ts";

const SR = 48000, BPM = 145;
const here = path.dirname(fileURLToPath(import.meta.url));
const descriptor = JSON.parse(fs.readFileSync(path.join(here, "../../../apps/web/public/wam/fm/descriptor.json"), "utf8")) as {
  cpu: { percentOfCore: number; per: string }; imports: string[]; parameters: { name: string; plate?: string; label?: string; hidden?: boolean }[]; faustMeta: { voices: number }; licence: string;
};
const hash = (...xs: Float32Array[]) => { const h = createHash("sha256"); for (const x of xs) h.update(Buffer.from(x.buffer, x.byteOffset, x.byteLength)); return h.digest("hex").slice(0, 16); };
const db = (x: number) => 20 * Math.log10(Math.max(x, 1e-12));

type Out = [Float32Array, Float32Array];
function run(params: Record<string, number>, events: EngineEvent[], frames: number, voices = 6, chunk = 512): Out {
  const p: Program = { modules: loadModules(["fm"]), buffers: 1, output: 0, units: [{ kind: "instrument", key: "i", type: "fm", voices, out: 0 }], params: { i: params } };
  const core = new EngineCore(p, SR);
  core.push(events);
  const out: Out = [new Float32Array(frames), new Float32Array(frames)];
  for (let at = 0; at < frames; at += chunk) core.render(at, Math.min(chunk, frames - at), out, at);
  return out;
}
const note = (n: number, on = 0, off?: number, extra: Partial<EngineEvent> = {}): EngineEvent[] => [
  { frame: on, key: "i", midi: [0x90, n, 110], ...extra }, ...(off === undefined ? [] : [{ frame: off, key: "i", midi: [0x80, n, 0] }]),
];
const mono = (o: Out) => Float32Array.from(o[0], (v, k) => (v + o[1][k]!) / 2);
const hz = (n: number) => 440 * 2 ** ((n - 69) / 12);

/** Level of one frequency (Hann-windowed Goertzel), linear amplitude of a sine of that level. */
function level(x: Float32Array, f: number, from: number, n: number): number {
  let re = 0, im = 0, norm = 0;
  for (let k = 0; k < n; k++) {
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * k) / n), a = (2 * Math.PI * f * k) / SR;
    re += x[from + k]! * w * Math.cos(a); im -= x[from + k]! * w * Math.sin(a); norm += w;
  }
  return (2 * Math.hypot(re, im)) / norm;
}
const rmsOf = (x: Float32Array, from: number, to: number) => Math.sqrt(x.subarray(from, to).reduce((s, v) => s + v * v, 0) / (to - from));

// A plain voice: C alone as a sine, no modulation, a held note, no velocity effect, the tone open, level 0 dB.
const PLAIN = { m1_index: 0, m2_to_m1: 0, m2_to_c: 0, feedback: 0, attack: 0.0005, sustain: 1, vel_index: 0, tone: 18000, level: 0, c_ratio: 1, m1_ratio: 1, m2_ratio: 1, c_wave: 0, m1_wave: 0, m2_wave: 0 };
const FROM = Math.round(SR * 0.25), N = 16384;
const A2 = 45, F0 = hz(A2);
const tone = (p: Record<string, number>, n = A2, frames = FROM + N + 100) => mono(run({ ...PLAIN, ...p }, note(n), frames, 1));
/** Level of harmonic k relative to the fundamental, dB. */
const harm = (x: Float32Array, k: number, f0 = F0) => db(level(x, f0 * k, FROM, N) / level(x, f0, FROM, N));

describe("the OPL waves (operator C alone, no modulation, note A2)", () => {
  it("sine: one line, every harmonic below -45 dB", () => {
    const x = tone({});
    for (let k = 2; k <= 9; k++) expect(harm(x, k), `harmonic ${k}`).toBeLessThan(-45);
  });
  it("half-sine: the even harmonics are there (a rectified sine), the sine's fundamental stays", () => {
    const x = tone({ c_wave: 1 });
    expect(harm(x, 2)).toBeGreaterThan(-15);
    expect(harm(x, 2)).toBeLessThan(0);
  });
  it("abs-sine: the fundamental is an octave down and gone; the second harmonic is the new fundamental", () => {
    const x = tone({ c_wave: 2 });
    expect(db(level(x, F0, FROM, N) / level(x, F0 * 2, FROM, N))).toBeLessThan(-30);
  });
  it("pulse-sine: silent between its pulses, so a good share of the samples are exactly zero", () => {
    const x = tone({ c_wave: 3 });
    const seg = x.subarray(FROM, FROM + N);
    expect(seg.filter((v) => Math.abs(v) < 1e-6).length / seg.length).toBeGreaterThan(0.3);
    expect(seg.filter((v) => v < -1e-6).length, "never negative").toBe(0);
  });
});

describe("operator ratios", () => {
  it("C ratio 2 plays an octave up, 3 a twelfth up, and 0 is one half", () => {
    const at = (r: number, f: number) => level(tone({ c_ratio: r }), f, FROM, N);
    expect(at(2, F0 * 2)).toBeGreaterThan(0.3); expect(at(2, F0)).toBeLessThan(0.02);
    expect(at(3, F0 * 3)).toBeGreaterThan(0.3);
    expect(at(0, F0 / 2)).toBeGreaterThan(0.3); expect(at(0, F0)).toBeLessThan(0.02);
  });
  it("C fine +50 cents moves the line by half a semitone", () => {
    const x = tone({ c_fine: 50 }, 69), f = hz(69); // A4: 50 cents is 12.8 Hz, wider than the analysis bins
    expect(level(x, f * 2 ** (50 / 1200), FROM, N)).toBeGreaterThan(level(x, f, FROM, N) * 3);
  });
});

describe("routing: four depth knobs, no algorithm switch", () => {
  const sidebands = (x: Float32Array) => { let s = 0; for (let k = 2; k <= 12; k++) s += level(x, F0 * k, FROM, N) ** 2; return Math.sqrt(s); };
  it("with every depth at zero the voice is a pure sine", () => expect(sidebands(tone({}))).toBeLessThan(0.01));
  it("M1 to C adds sidebands, more with more index", () => {
    const a = sidebands(tone({ m1_index: 1 })), b = sidebands(tone({ m1_index: 4 }));
    expect(a).toBeGreaterThan(0.05); expect(b).toBeGreaterThan(a);
  });
  it("M2 to C does the same from the other side (parallel), and M2 to M1 is only heard through M1 (a stack)", () => {
    expect(sidebands(tone({ m2_to_c: 3 }))).toBeGreaterThan(0.1);
    expect(sidebands(tone({ m2_to_m1: 5 }))).toBeLessThan(0.01); // M1 reaches C at index 0: M2 changes M1 only
    expect(sidebands(tone({ m2_to_m1: 5, m1_index: 3 }))).not.toBeCloseTo(sidebands(tone({ m1_index: 3 })), 1);
  });
  it("feedback on M2 makes M2 brighter, and M2 reaches the sound through M2 to C", () => {
    expect(sidebands(tone({ m2_to_c: 2, feedback: 1 }))).not.toBeCloseTo(sidebands(tone({ m2_to_c: 2 })), 2);
  });
  it("full feedback stays finite and bounded", () => {
    const x = tone({ m2_to_c: 10, m1_index: 10, m2_to_m1: 10, feedback: 1 });
    expect(x.every((v) => Number.isFinite(v) && Math.abs(v) <= 1.5)).toBe(true);
  });
});

describe("envelopes", () => {
  it("M1's envelope opens the sound bright and lets it fall: the early sidebands are stronger than the late ones", () => {
    const x = mono(run({ ...PLAIN, m1_index: 4, m1_d: 0.15, m1_s: 0, m1_a: 0.001 }, note(A2), SR, 1));
    const side = (from: number) => { let s = 0; for (let k = 2; k <= 8; k++) s += level(x, F0 * k, from, 4096) ** 2; return Math.sqrt(s); };
    expect(side(200)).toBeGreaterThan(side(SR / 2) * 4);
  });
  it("the amp envelope shapes loudness: a short decay to zero sustain dies away", () => {
    const x = mono(run({ ...PLAIN, decay: 0.1, sustain: 0 }, note(A2), SR, 1));
    expect(rmsOf(x, SR / 2, SR / 2 + 2000)).toBeLessThan(rmsOf(x, 100, 2100) * 0.05);
  });
  it("the release lets the note ring after the key is up", () => {
    const x = mono(run({ ...PLAIN, release: 0.5 }, note(A2, 0, 12000), 40000, 1));
    expect(rmsOf(x, 14000, 16000)).toBeGreaterThan(0.05);
    expect(rmsOf(x, 38000, 40000)).toBeLessThan(0.02);
  });
});

describe("pitch envelope", () => {
  it("+12 semitones falling over 0.1 s: the note starts an octave up and settles on its own pitch", () => {
    const x = mono(run({ ...PLAIN, p_amount: 12, p_decay: 0.05 }, note(A2), SR, 1));
    expect(level(x, F0 * 2, 100, 2048)).toBeGreaterThan(level(x, F0, 100, 2048));
    expect(level(x, F0, SR / 2, 8192)).toBeGreaterThan(level(x, F0 * 2, SR / 2, 8192) * 10);
  });
  it("-12 starts an octave down", () => {
    const x = mono(run({ ...PLAIN, p_amount: -12, p_decay: 0.05 }, note(A2), SR, 1));
    expect(level(x, F0 / 2, 100, 2048)).toBeGreaterThan(level(x, F0, 100, 2048));
  });
});

describe("mono and glide (the engine's slide event moves a held voice)", () => {
  const slid = (mono_: number) => {
    const events = [...note(57, 0, undefined), { frame: 12000, key: "i", midi: [0x90, 69, 110] as number[], slide: true }];
    return mono(run({ ...PLAIN, mono: mono_, glide: 0.4 }, events, 12000 + 4096 * 2, 6));
  };
  it("mono off: a slid note is at its new pitch at once", () => {
    const x = slid(0);
    expect(level(x, 440, 12000 + 200, 2048)).toBeGreaterThan(level(x, 220, 12000 + 200, 2048) * 5);
  });
  it("mono on: a slid note glides there, so just after the slide it is still near the old pitch", () => {
    const x = slid(1);
    const near = level(x, 220, 12000 + 200, 2048), far = level(x, 440, 12000 + 200, 2048);
    expect(near + 0.01).toBeGreaterThan(far * 0.5); // the energy sits between the two pitches, not at 440
    expect(level(x, 440, 12000 + 200, 2048)).toBeLessThan(level(slid(0), 440, 12000 + 200, 2048) * 0.5);
  });
});

describe("unison", () => {
  const two = (p: Record<string, number>) => run({ ...PLAIN, ...p }, note(69), SR, 1);
  const apart = (a: Float32Array, b: Float32Array) => a.reduce((m, v, k) => Math.max(m, Math.abs(v - b[k]!)), 0);
  it("off: both channels carry the same signal", () => {
    const [l, r] = two({ unison: 0, detune: 50, width: 1 });
    expect(apart(l, r)).toBeLessThan(1e-5);
  });
  it("on at full width: the two copies sit left and right, detuned apart", () => {
    const [l, r] = two({ unison: 1, detune: 50, width: 1 });
    expect(apart(l, r)).toBeGreaterThan(0.1);
    const f = hz(69), lo = f * 2 ** (-25 / 1200), hi = f * 2 ** (25 / 1200);
    expect(level(l, lo, 8000, 32768)).toBeGreaterThan(level(l, hi, 8000, 32768) * 3);
    expect(level(r, hi, 8000, 32768)).toBeGreaterThan(level(r, lo, 8000, 32768) * 3);
  });
  it("on at width 0: collapsed to the centre, both channels equal", () => {
    const [l, r] = two({ unison: 1, detune: 50, width: 0 });
    expect(apart(l, r)).toBeLessThan(1e-5);
  });
});

describe("key scaling and the anti-alias limit", () => {
  /** The share of the energy that is not at a harmonic of the note: aliasing (and FM's own inharmonic sidebands, none here: all ratios are 1). */
  function inharmonicShare(x: Float32Array, f0: number): number {
    const n = 8192, from = FROM, bins = new Float64Array(n / 2);
    let total = 0;
    for (let b = 1; b < n / 2; b++) {
      const f = (b * SR) / n, m = level(x, f, from, n); // slow but exact; 4096 bins, one-off
      bins[b] = m * m; total += m * m;
    }
    let harmonic = 0;
    for (let b = 1; b < n / 2; b++) {
      const f = (b * SR) / n, k = Math.round(f / f0);
      if (k >= 1 && Math.abs(f - k * f0) < f0 * 0.04 + (SR / n) * 2) harmonic += bins[b]!;
    }
    return 1 - harmonic / total;
  }
  it("the top note at full M1 index stays clean enough: the share of aliased energy is below a bound", () => {
    const top = 96; // C7, 2093 Hz
    const x = tone({ m1_index: 10 }, top, FROM + 8192 + 100);
    expect(inharmonicShare(x, hz(top))).toBeLessThan(0.35);
  });
  it("key scale 1 takes the modulation down as notes rise: a high note has fewer sidebands than at key scale 0", () => {
    const side = (ks: number) => { const x = tone({ m1_index: 6, keyscale: ks }, 84, FROM + N + 100); const f0 = hz(84); let s = 0; for (let k = 2; k <= 5; k++) s += level(x, f0 * k, FROM, N) ** 2; return Math.sqrt(s); };
    expect(side(1)).toBeLessThan(side(0) * 0.8);
  });
});

describe("the LFO", () => {
  it("to pitch is a vibrato: the energy at the note's own frequency falls and is spread around it", () => {
    const off = tone({ lfo_target: 0, lfo_amount: 0, lfo_rate: 5 }, 57, FROM + N + 100), on = tone({ lfo_target: 0, lfo_amount: 1, lfo_rate: 5 }, 57, FROM + N + 100);
    expect(level(off, 220, FROM, N)).toBeGreaterThan(level(on, 220, FROM, N) * 1.4);
  });
  it("to the M1 index sweeps the brightness; at amount 0 it does not", () => {
    const series = (amount: number) => {
      const x = mono(run({ ...PLAIN, m1_index: 3, lfo_target: 1, lfo_amount: amount, lfo_rate: 2, lfo_shape: 0 }, note(A2), SR * 2, 1));
      return Array.from({ length: 8 }, (_, k) => db(level(x, F0 * 3, 4000 + k * 11000, 2048)));
    };
    const spread = (v: number[]) => Math.max(...v) - Math.min(...v);
    expect(spread(series(1))).toBeGreaterThan(spread(series(0)) + 3);
  });
  it("to the tone cutoff sweeps the low-pass", () => {
    const x = mono(run({ ...PLAIN, m1_index: 4, tone: 3000, lfo_target: 2, lfo_amount: 1, lfo_rate: 1 }, note(A2), SR * 2, 1));
    const lvl = Array.from({ length: 8 }, (_, k) => db(level(x, F0 * 10, 4000 + k * 11000, 2048)));
    expect(Math.max(...lvl) - Math.min(...lvl)).toBeGreaterThan(3);
  });
});

describe("cost", () => {
  it("the descriptor carries a measured cost per voice under the target, for a module with 6 voices", () => {
    expect(descriptor.cpu.per).toBe("voice");
    expect(descriptor.faustMeta.voices).toBe(6);
    expect(descriptor.cpu.percentOfCore).toBeGreaterThan(0.05);
    expect(descriptor.cpu.percentOfCore).toBeLessThan(2.5);
  });
  it("only control-rate math imports", () => expect(descriptor.imports.sort()).toEqual(["_expf", "_powf"]));
  it("six voices sounding run far faster than real time", () => {
    const events = [45, 52, 57, 60, 64, 69].flatMap((n) => note(n));
    const t0 = performance.now();
    run({ unison: 1, lfo_amount: 0.5, m1_index: 4, m2_to_m1: 3, feedback: 0.5 }, events, SR * 3, 6);
    expect(performance.now() - t0).toBeLessThan(3000 * 0.3);
  });
});

describe("determinism and chunk size (live and offline render the same samples)", () => {
  const events = [57, 60, 64, 69].flatMap((n, i) => note(n, i * 4000, i * 4000 + 9000, i === 3 ? { slide: true } : {}));
  const params = { m1_index: 3, m2_to_m1: 2, feedback: 0.4, lfo_amount: 0.4, lfo_target: 1, unison: 1, p_amount: 7, mono: 1 };
  it("the same events give the same samples, twice", () => expect(hash(...run(params, events, 40000))).toBe(hash(...run(params, events, 40000))));
  it("block sizes of 64, 128 and 4096 give exactly the samples of 512", () => {
    const ref = hash(...run(params, events, 40000, 6, 512));
    for (const c of [64, 128, 4096]) expect(hash(...run(params, events, 40000, 6, c)), `chunk ${c}`).toBe(ref);
  });
});

describe("in a song", () => {
  it("an fm channel compiles as an instrument with 6 voices, renders and exports", () => {
    const p = psyPattern({ idPrefix: "p", bars: 1 });
    const lead = [57, 60, 64, 60].map((pitch, i) => ({ id: `n${i}`, pitch, start: i, duration: 0.9, velocity: 0.9, slide: false }));
    const song = Song.parse({
      schemaVersion: 1, id: "fs", title: "FM", created: "x", updated: "x", tempo: [{ beat: 0, bpm: BPM }],
      channels: [
        { id: "kick", name: "Kick", kind: "instrument", instrument: { nodes: [{ id: "inst", module: { id: "kick", version: "0.1.0" } }] } },
        { id: "lead", name: "FM", kind: "instrument", instrument: { nodes: [{ id: "inst", module: { id: "fm", version: "0.1.0" }, state: { params: { m1_index: 3, unison: 1 } } }] }, volDb: -6 },
      ],
      patterns: [{ id: "roll", kind: "midi", name: "Roll", lengthBeats: 4, notes: { kick: p.kick, lead } }],
      lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "roll", start: 0, length: 8 }] }],
    });
    const compiled = compileSong(song, installedModules());
    expect(installedModules().get("fm")).toMatchObject({ instrument: true });
    expect(compiled.program.units.find((u) => u.type === "fm")).toMatchObject({ kind: "instrument", type: "fm" });
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "fm-")), "s.wav");
    const r = renderSongToFile(song, file, { tailSeconds: 1 });
    expect(r.peakDb).toBeGreaterThan(-30);
    expect(decodeWav(fs.readFileSync(file)).channels).toHaveLength(2);
    void songEvents;
  });
  it("the descriptor has a plate and a label for every visible parameter, and a licence on record", () => {
    for (const p of descriptor.parameters) if (!["freq", "gain", "gate"].includes(p.name)) expect(p.plate, p.name).toBeTruthy();
    for (const p of descriptor.parameters.filter((q) => !q.hidden && !["freq", "gain", "gate"].includes(q.name))) expect(p.label, p.name).toBeTruthy();
    expect(descriptor.licence).toMatch(/STK|MIT|permissive|Original|LicenseRef|CC0/i);
  });
});
