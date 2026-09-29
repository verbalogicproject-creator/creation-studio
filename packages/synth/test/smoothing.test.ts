// A control moved while a note sounds must not click (LABS 22). Each test renders a held note, steps
// one parameter by a large amount at a known frame through EngineCore.push, and compares the largest
// sample-to-sample jump in the 64 frames after the step with the largest jump the same sound makes
// anywhere around that frame without the step (its own steepest slope). The signals are chosen smooth
// (a low note; the filter nearly closed where the filter is not what moves), so the oscillator's own
// edges cannot hide a click, and the step lands on the loudest sample, where an unsmoothed change
// jumps most. A cutoff step is tried at twelve places along one period, because it only shows where
// the saw's edge passes the filter. The modules from before smoothing score 4x to 1000x here (the
// TPT cutoff, the mildest, 11x at its worst place); the smoothed ones score 1 or less (cutoff: 2.6).
import { describe, expect, it } from "vitest";
import { EngineCore, type EngineEvent, type Program } from "../src/index.ts";
import { loadModules } from "../src/node/index.ts";

const SR = 48000;
const WINDOW = 64; // frames after the step that must stay free of a jump
const CLICK_LIMIT = 2; // the largest jump may be this many times the reference's steepest slope
const CUTOFF_LIMIT = 4; // ...for a cutoff step, judged at its worst place in the period

const render = (core: EngineCore, frames: number) => {
  const out = [new Float32Array(frames), new Float32Array(frames)];
  for (let at = 0; at < frames; at += 512) core.render(at, Math.min(512, frames - at), out, at);
  return out[0]!;
};
const maxJump = (x: Float32Array, from: number, n = WINDOW) => {
  let m = 0;
  for (let k = from; k < from + n; k++) m = Math.max(m, Math.abs(x[k]! - x[k - 1]!));
  return m;
};
/** The steepest slope the reference makes around `at` (2400 frames, about 2 to 3 periods of the low notes used here). */
const steepest = (ref: Float32Array, at: number) => maxJump(ref, at - 1200, 2400);
const rms = (x: Float32Array, from: number, to: number) => Math.sqrt(x.subarray(from, to).reduce((s, v) => s + v * v, 0) / (to - from));

/** One instrument (or an instrument into an effect) with its parameters and events. */
function run(program: { type: string; voices?: number; params?: Record<string, number>; effect?: { type: string; params: Record<string, number> } }, events: EngineEvent[], frames: number) {
  const units: Program["units"] = [{ kind: "instrument", key: "i", type: program.type, voices: program.voices ?? 1, out: 0 }];
  if (program.effect) units.push({ kind: "effect", key: "fx", type: program.effect.type, in: [0], out: 1 });
  const types = [program.type, ...(program.effect ? [program.effect.type] : [])];
  const p: Program = { modules: loadModules(types), buffers: program.effect ? 2 : 1, output: program.effect ? 1 : 0, units, params: { i: program.params ?? {}, ...(program.effect ? { fx: program.effect.params } : {}) } };
  const core = new EngineCore(p, SR);
  core.push(events);
  return render(core, frames);
}

type Case = {
  name: string;
  type: string;
  note: number;
  /** Parameters of the unit that moves and the parameters of every other one. */
  target: "i" | "fx";
  param: string;
  base: Record<string, number>;
  /** The step for the click check (big, from base to `to`), and the step for the arrival check (from `low` to `high`). */
  to: number;
  low: number;
  high: number;
  effect?: { type: string; params: Record<string, number> };
  /** Where in the note to step (frames), and how far to look for the arrival (frames after the step). */
  at: number;
  /** Where the step lands: on the loudest sample within this many frames after `at` (a level or a wet step jumps most there)... */
  peakSearch?: number;
  /** ...or at each of twelve places along one period of the note, the worst counting. */
  scan?: boolean;
};

const CASES: Case[] = [
  { name: "PsyBass Moog level", type: "psybass-moog", note: 31, target: "i", param: "level", base: { cutoff: 40, env_amount: 0, reso: 0, sustain: 1, level: -6 }, to: -30, low: -30, high: -6, at: 3000, peakSearch: 1200 },
  { name: "PsyBass Moog cutoff", type: "psybass-moog", note: 31, target: "i", param: "cutoff", base: { cutoff: 300, env_amount: 0, reso: 0.35, sustain: 1 }, to: 3000, low: 300, high: 1500, at: 3000, scan: true },
  { name: "PsyBass v2 level", type: "psybass", note: 31, target: "i", param: "level", base: { cutoff: 40, env_amount: 0, reso: 0, sustain: 1, level: -6 }, to: -30, low: -30, high: -6, at: 3000, peakSearch: 1200 },
  { name: "PsyBass v2 cutoff", type: "psybass", note: 31, target: "i", param: "cutoff", base: { cutoff: 300, env_amount: 0, reso: 0.35, sustain: 1 }, to: 3000, low: 300, high: 1500, at: 3000, scan: true },
  { name: "Kick level", type: "kick", note: 36, target: "i", param: "level", base: { decay: 2, level: -3 }, to: -30, low: -30, high: -3, at: 6000, peakSearch: 900 },
  { name: "Zita wet", type: "psybass-moog", note: 31, target: "fx", param: "wet", base: { cutoff: 40, env_amount: 0, reso: 0, sustain: 1 }, effect: { type: "zita", params: { wet: 0.25 } }, to: 1, low: 0, high: 1, at: 12000, peakSearch: 1200 },
];

/** The frame of the loudest sample of `x` in [from, from + span): the step lands on a peak, where an unsmoothed change jumps the most. */
const peakAt = (x: Float32Array, from: number, span: number) => {
  let best = from;
  for (let k = from; k < from + span; k++) if (Math.abs(x[k]!) > Math.abs(x[best]!)) best = k;
  return best;
};

function events(c: Case, extra: EngineEvent[] = []): EngineEvent[] {
  return [{ frame: 0, key: "i", midi: [0x90, c.note, 100] }, ...extra];
}
const cfg = (c: Case, params: Record<string, number>) => ({
  type: c.type,
  params: c.target === "i" ? { ...c.base, ...params } : c.base,
  effect: c.effect ? { type: c.effect.type, params: c.target === "fx" ? { ...c.effect.params, ...params } : c.effect.params } : undefined,
});

describe("a parameter step during a note does not click", () => {
  for (const c of CASES) {
    it(`${c.name}: no click after a large step, and the new value arrives`, () => {
      const frames = c.at + Math.round(SR * 0.3);
      const ref = run(cfg(c, {}), events(c), frames);
      const period = SR / (440 * 2 ** ((c.note - 69) / 12));
      const steps = c.scan ? Array.from({ length: 12 }, (_, k) => c.at + Math.round((k * period) / 12)) : [peakAt(ref, c.at, c.peakSearch ?? 800)];
      let worst = 0;
      for (const step of steps) {
        const stepped = run(cfg(c, {}), events(c, [{ frame: step, key: c.target, param: c.param, value: c.to }]), frames);
        expect(steepest(ref, step), "reference has no signal to judge against").toBeGreaterThan(0);
        worst = Math.max(worst, maxJump(stepped, step) / steepest(ref, step));
        for (let k = 0; k < step; k++) if (stepped[k] !== ref[k]) throw new Error(`the sample at ${k} changed before the step at ${step}`);
      }
      expect(worst).toBeLessThan(c.scan ? CUTOFF_LIMIT : CLICK_LIMIT);

      // Arrival: after 50 ms the output matches a render that had the new value from the start.
      const from = run(cfg(c, { [c.param]: c.low }), events(c, [{ frame: c.at, key: c.target, param: c.param, value: c.high }]), frames);
      const direct = run(cfg(c, { [c.param]: c.high }), events(c), frames);
      const a = c.at + Math.round(SR * 0.05), b = a + 2400;
      const diff = new Float32Array(b - a).map((_, k) => from[a + k]! - direct[a + k]!);
      expect(rms(diff, 0, diff.length) / rms(direct, a, b)).toBeLessThan(0.06);
      // ...and it really is a change: it differs from a render that never moved.
      const still = run(cfg(c, { [c.param]: c.low }), events(c), frames);
      const moved = new Float32Array(b - a).map((_, k) => from[a + k]! - still[a + k]!);
      expect(rms(moved, 0, moved.length) / rms(still, a, b)).toBeGreaterThan(0.1);
    });
  }
});

describe("envelope settings can move while a note sounds", () => {
  // The envelopes integrate, so a changed decay, sustain or release changes the slope, never the level.
  const bass = { cutoff: 40, env_amount: 0, reso: 0 };
  const cases: { name: string; type: string; note: number; base: Record<string, number>; param: string; to: number; at: number; off: number }[] = [
    { name: "PsyBass Moog sustain, during the sustain", type: "psybass-moog", note: 31, base: { ...bass, decay: 0.05, sustain: 0.2 }, param: "sustain", to: 0.9, at: 6000, off: 40000 },
    { name: "PsyBass Moog decay, during the decay", type: "psybass-moog", note: 31, base: { ...bass, decay: 1, sustain: 0.1 }, param: "decay", to: 0.05, at: 3000, off: 40000 },
    { name: "PsyBass Moog attack, after the attack", type: "psybass-moog", note: 31, base: { ...bass, sustain: 1 }, param: "attack", to: 0.5, at: 3000, off: 40000 },
    { name: "PsyBass Moog release, during the release", type: "psybass-moog", note: 31, base: { ...bass, sustain: 1, release: 0.05 }, param: "release", to: 2, at: 3300, off: 3000 },
    { name: "PsyBass v2 sustain, during the sustain", type: "psybass", note: 31, base: { ...bass, decay: 0.05, sustain: 0.2 }, param: "sustain", to: 0.9, at: 6000, off: 40000 },
    { name: "Kick decay (the user's slider)", type: "kick", note: 36, base: { decay: 0.3 }, param: "decay", to: 2, at: 4000, off: 40000 },
    { name: "Kick pitch_decay", type: "kick", note: 36, base: { decay: 2, pitch_decay: 0.04 }, param: "pitch_decay", to: 0.3, at: 3000, off: 40000 },
  ];
  for (const c of cases) {
    it(`${c.name}`, () => {
      const ev = (extra: EngineEvent[]): EngineEvent[] => [{ frame: 0, key: "i", midi: [0x90, c.note, 100] }, { frame: c.off, key: "i", midi: [0x80, c.note, 0] }, ...extra];
      const frames = c.at + 6000;
      const ref = run({ type: c.type, params: c.base }, ev([]), frames);
      const step = peakAt(ref, c.at, 900);
      const stepped = run({ type: c.type, params: c.base }, ev([{ frame: step, key: "i", param: c.param, value: c.to }]), frames);
      expect(steepest(ref, step)).toBeGreaterThan(0);
      expect(maxJump(stepped, step) / steepest(ref, step)).toBeLessThan(CLICK_LIMIT);
    });
  }
});

describe("notes start on their exact frame, with the parameters they should have", () => {
  for (const [type, note] of [["psybass-moog", 31], ["psybass", 31], ["kick", 36]] as const) {
    it(`${type}: silent before the note-on, sounding at it (frame 1000 is not on a block boundary)`, () => {
      const out = run({ type, params: { sustain: 1 } }, [{ frame: 1000, key: "i", midi: [0x90, note, 100] }], 4000);
      for (let k = 0; k < 1000; k++) expect(out[k]).toBe(0);
      const first = out.findIndex((x) => x !== 0);
      expect(first).toBeGreaterThanOrEqual(1000);
      expect(first).toBeLessThanOrEqual(1002);
      // Not faded in by a glide from zero: within 5 ms the note is at 60 % of what it reaches within 30 ms.
      expect(Math.max(...out.subarray(1000, 1240).map(Math.abs))).toBeGreaterThan(0.6 * Math.max(...out.subarray(1000, 2440).map(Math.abs)));
    });

    it(`${type}: a note on a voice that slept while a parameter changed starts at the new value at once`, () => {
      // One voice, two notes far apart; the level changes while the voice sleeps in between.
      const second = 40000;
      const notes: EngineEvent[] = [
        { frame: 0, key: "i", midi: [0x90, note, 100] }, { frame: 300, key: "i", midi: [0x80, note, 0] },
        { frame: second, key: "i", midi: [0x90, note, 100] }, { frame: second + 2000, key: "i", midi: [0x80, note, 0] },
      ];
      const base = { cutoff: 300, env_amount: 0, decay: 0.05, release: 0.01, level: -6 };
      const late = run({ type, params: base }, [...notes, { frame: 20000, key: "i", param: "level", value: -20 }], second + 2400);
      const early = run({ type, params: { ...base, level: -20 } }, notes, second + 2400);
      const peak = Math.max(...early.subarray(second, second + 2400).map(Math.abs));
      expect(peak).toBeGreaterThan(0.001);
      // The first note differs (it was played at another level), but the second is the same audio: the
      // voice's states are frozen while it sleeps, and its glides start at their targets.
      let worst = 0;
      for (let k = second; k < second + 2400; k++) worst = Math.max(worst, Math.abs(late[k]! - early[k]!));
      expect(worst).toBeLessThan(2e-3 * peak);
    });
  }
});

describe("the reverb does not fade in when a render starts", () => {
  it("Zita: the first samples of a loud input come out at their full level", () => {
    // A bass note straight into the reverb with wet 0: the output must be the dry note at the level
    // knob's value from the very first frames, not ramping up from zero.
    const dry = run({ type: "psybass-moog", params: { cutoff: 40, env_amount: 0, sustain: 1 } }, [{ frame: 0, key: "i", midi: [0x90, 31, 100] }], 3000);
    const wet = run({ type: "psybass-moog", params: { cutoff: 40, env_amount: 0, sustain: 1 }, effect: { type: "zita", params: { wet: 0, level: 0 } } }, [{ frame: 0, key: "i", midi: [0x90, 31, 100] }], 3000);
    for (let k = 0; k < 3000; k++) expect(wet[k]).toBeCloseTo(dry[k]!, 6);
  });
});
