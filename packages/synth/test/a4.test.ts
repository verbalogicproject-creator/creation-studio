// Task A4-sync: the tempo-locked Psy Bass envelope. The amplitude envelope is one 1/16 note long
// (15000 / bpm ms) and is finished before the next step; a slide re-arms the step timer; env_link makes
// the filter follow the amplitude envelope; sync off is v2 (the goldens in a3a.test.ts stay).
import { describe, expect, it } from "vitest";
import { EngineCore, Song, type EngineEvent, type Program } from "../src/index.ts";
import { compileSong } from "../src/engine/compile.ts";
import { songEvents } from "../src/engine/events.ts";
import { installedModules, loadModules } from "../src/node/index.ts";

const SR = 48000;
const stepFrames = (bpm: number) => (SR * 15) / bpm;
const db = (x: number) => 20 * Math.log10(x);
const rms = (x: Float32Array, from: number, to: number) => Math.sqrt(x.subarray(from, to).reduce((s, v) => s + v * v, 0) / Math.max(1, to - from));
const peak = (x: Float32Array, from: number, to: number) => x.subarray(from, to).reduce((m, v) => Math.max(m, Math.abs(v)), 0);

function render(core: EngineCore, frames: number, start = 0) {
  const out = [new Float32Array(frames), new Float32Array(frames)];
  for (let at = 0; at < frames; at += 512) core.render(start + at, Math.min(512, frames - at), out, at);
  return out[0]!;
}
function run(params: Record<string, number>, events: EngineEvent[], frames: number, voices = 1): Float32Array {
  const p: Program = { modules: loadModules(["psybass"]), buffers: 1, output: 0, units: [{ kind: "instrument", key: "i", type: "psybass", voices, out: 0 }], params: { i: params } };
  const core = new EngineCore(p, SR);
  core.push(events);
  return render(core, frames);
}
const on = (n: number, frame: number, extra: Partial<EngineEvent> = {}): EngineEvent => ({ frame, key: "i", midi: [0x90, n, 110], ...extra });
const off = (n: number, frame: number): EngineEvent => ({ frame, key: "i", midi: [0x80, n, 0] });
const param = (name: string, value: number, frame: number): EngineEvent => ({ frame, key: "i", param: name, value, rampFrames: 0 });

/** A bass with the sync envelope: a 25 ms hold, half the rest decay, a fifth release. */
const SYNC = { sync: 1, hold: 0.025, sync_decay: 0.5, sync_release: 0.2, sustain: 0.4, cutoff: 300, env_amount: 1500 };
/** The last frame at which the output is above `floor` (absolute). */
const lastAbove = (x: Float32Array, from: number, floor: number) => { for (let k = x.length - 1; k >= from; k--) if (Math.abs(x[k]!) > floor) return k; return -1; };

describe("the envelope is one 1/16 note long", () => {
  for (const bpm of [120, 145, 160]) {
    it(`${bpm} BPM: a held note ends at 15000/bpm ms (${(15000 / bpm).toFixed(1)} ms), within one block`, () => {
      const step = stepFrames(bpm);
      const x = run({ ...SYNC, bpm }, [on(31, 0)], Math.round(step * 3)); // the gate stays up for three steps
      const end = lastAbove(x, 0, 1e-5);
      expect(end).toBeGreaterThan(step - 128);
      expect(end).toBeLessThanOrEqual(Math.ceil(step));
      expect(peak(x, Math.ceil(step) + 8, x.length)).toBe(0); // nothing after it: the release finished the note
    });

    it(`${bpm} BPM: in a 16th-note roll every note is at the floor before the next step starts`, () => {
      const step = stepFrames(bpm), n = 12;
      // Notes 1.5 steps long on four voices: the gate would overlap the next note, the timer does not.
      const ev = Array.from({ length: n }, (_, k) => [on(31 + (k % 3) * 12, Math.round(k * step)), off(31 + (k % 3) * 12, Math.round((k + 1.5) * step))]).flat();
      const x = run({ ...SYNC, bpm }, ev, Math.round((n + 1) * step), 4);
      const top = peak(x, 0, x.length);
      for (let k = 1; k <= n; k++) {
        const at = Math.round(k * step);
        expect(db(Math.max(1e-9, peak(x, at - 1, at)) / top), `last frame of step ${k}`).toBeLessThan(-60);
      }
    });
  }

  it("the hold holds the level, then it falls, and the note is gone at the step", () => {
    const step = stepFrames(145);
    const x = run({ ...SYNC, bpm: 145, cutoff: 40, env_amount: 0, reso: 0, attack: 0.001 }, [on(31, 0)], Math.round(step * 2));
    const win = (a: number, b: number) => peak(x, Math.round(a * SR / 1000), Math.round(b * SR / 1000));
    expect(win(15, 25)).toBeGreaterThan(win(5, 15) * 0.85);
    expect(win(60, 70)).toBeLessThan(win(15, 25) * 0.7);
    expect(win(103.4 + 5, 250)).toBe(0);
  });

  it("sync_release wins the remainder: decay + release never exceed the step (sync_decay 0.9, sync_release 0.6 still ends at the step)", () => {
    const step = stepFrames(145);
    const x = run({ ...SYNC, bpm: 145, sync_decay: 0.9, sync_release: 0.6 }, [on(31, 0)], Math.round(step * 2));
    expect(lastAbove(x, 0, 1e-5)).toBeLessThanOrEqual(Math.ceil(step));
    expect(lastAbove(x, 0, 1e-5)).toBeGreaterThan(step - 128);
  });

  it("attack and hold longer than the step are clamped to it", () => {
    const step = stepFrames(145);
    const x = run({ ...SYNC, bpm: 145, attack: 0.5, hold: 0.5 }, [on(31, 0)], Math.round(step * 2));
    expect(lastAbove(x, 0, 1e-5)).toBeLessThanOrEqual(Math.ceil(step));
    expect(peak(x, Math.ceil(step) + 8, x.length)).toBe(0);
  });
});

describe("the forced release", () => {
  it("a note held for two beats is silent from its step on, and a real note-off late in the step still ends by the step", () => {
    const step = stepFrames(145), twoBeats = Math.round(SR * 2 * 60 / 145);
    const held = run({ ...SYNC, bpm: 145 }, [on(31, 0), off(31, twoBeats)], twoBeats + 4000);
    expect(peak(held, Math.ceil(step) + 8, held.length)).toBe(0);
    expect(peak(held, 0, Math.round(step * 0.5))).toBeGreaterThan(0.01);
    const early = run({ ...SYNC, bpm: 145, sync_release: 0.6 }, [on(31, 0), off(31, Math.round(step * 0.9))], Math.round(step * 2));
    expect(peak(early, Math.ceil(step) + 8, early.length)).toBe(0);
  });
});

describe("a slide re-arms the step timer", () => {
  const p = { ...SYNC, bpm: 145, cutoff: 120, env_amount: 0, reso: 0, sustain: 0.6, sync_decay: 0.2, slide_time: 0.06 };
  const step = stepFrames(145);
  const ms = (t: number) => Math.round(t * SR / 1000);
  /** Frequency from the positive-going zero crossings in [from, to): (crossings - 1) periods over the span between the first and the last, each placed by linear interpolation. */
  const crossings = (x: Float32Array, from: number, to: number) => {
    const t: number[] = [];
    for (let k = from + 1; k < to; k++) if (x[k - 1]! <= 0 && x[k]! > 0) t.push(k - 1 + -x[k - 1]! / (x[k]! - x[k - 1]!));
    return t.length < 2 ? NaN : ((t.length - 1) * SR) / (t.at(-1)! - t[0]!);
  };
  const slideAt = Math.round(step * 0.5);
  const ev = [on(31, 0), on(43, slideAt, { slide: true }), off(43, slideAt + Math.round(step * 2))]; // no off for the first: the voice stays held
  const x = run(p, ev, Math.round(step * 4));

  it("the slid note lasts a step from the slide, not from the first note-on", () => {
    expect(peak(x, slideAt + Math.round(step * 0.7), slideAt + Math.round(step * 0.9))).toBeGreaterThan(0.1 * peak(x, 0, slideAt));
    expect(lastAbove(x, slideAt, 1e-5)).toBeGreaterThan(slideAt + step - 128);
    expect(lastAbove(x, slideAt, 1e-5)).toBeLessThanOrEqual(slideAt + Math.ceil(step));
    expect(peak(x, slideAt + Math.ceil(step) + 8, x.length)).toBe(0);
  });
  it("no silence and no jump at the slide, and the pitch glides", () => {
    for (let a = slideAt - ms(2); a < slideAt + Math.round(step * 0.8); a += ms(5)) expect(rms(x, a, a + ms(5)), `5 ms at ${a}`).toBeGreaterThan(0.01 * peak(x, 0, slideAt));
    const jump = (from: number, to: number) => { let m = 0; for (let k = from; k < to; k++) m = Math.max(m, Math.abs(x[k]! - x[k - 1]!)); return m; };
    expect(jump(slideAt - 8, slideAt + 64)).toBeLessThan(2 * jump(ms(12), ms(45)));
    const f1 = crossings(x, ms(2), slideAt), early = crossings(x, slideAt + ms(2), slideAt + ms(32)), f2 = crossings(x, slideAt + ms(45), slideAt + ms(95));
    expect(f1).toBeGreaterThan(44); expect(f1).toBeLessThan(56); // G1, 49 Hz
    expect(f2).toBeGreaterThan(92); expect(f2).toBeLessThan(104); // G2, 98 Hz
    expect(early).toBeGreaterThan(f1 * 1.05); expect(early).toBeLessThan(f2 * 0.98);
  });
  it("slides exactly on the step (a roll of slid 16ths): each slid note gets its own step and the hop is a ramp, not a jump", () => {
    const seq = [31, 43, 34, 46, 31, 43].map((n, k) => on(n, Math.round(k * step), k ? { slide: true } : {}));
    const y = run(p, [...seq, off(43, Math.round(6.5 * step))], Math.round(8 * step));
    for (let k = 1; k < 6; k++) expect(peak(y, Math.round(k * step) + 200, Math.round((k + 0.7) * step))).toBeGreaterThan(0.1 * peak(y, 0, y.length));
    expect(peak(y, Math.round(7 * step) + 8, y.length)).toBe(0);
    let worst = 0;
    for (let k = 1; k < 6; k++) for (let i = Math.round(k * step) - 4; i < Math.round(k * step) + 48; i++) worst = Math.max(worst, Math.abs(y[i]! - y[i - 1]!));
    expect(worst).toBeLessThan(0.05 * peak(y, 0, y.length));
  });
  it("the engine bumps `retrig` once per slide, and only on a slide", () => {
    const core = new EngineCore({ modules: loadModules(["psybass"]), buffers: 1, output: 0, units: [{ kind: "instrument", key: "i", type: "psybass", voices: 1, out: 0 }], params: { i: p } }, SR);
    core.push([on(31, 0), on(43, 600, { slide: true }), on(31, 1200, { slide: true })]);
    render(core, 512, 0);
    expect(core.readParam("i", "retrig")).toBe(0);
    render(core, 512, 512);
    expect(core.readParam("i", "retrig")).toBe(1);
    render(core, 1024, 1024);
    expect(core.readParam("i", "retrig")).toBe(2);
  });
  it("a module without `retrig` is left alone by a slide (the kick)", () => {
    const core = new EngineCore({ modules: loadModules(["kick"]), buffers: 1, output: 0, units: [{ kind: "instrument", key: "i", type: "kick", voices: 1, out: 0 }] }, SR);
    core.push([on(36, 0), on(40, 100, { slide: true })]);
    expect(() => render(core, 512)).not.toThrow();
    expect(core.readParam("i", "retrig")).toBeUndefined();
  });
});

describe("env_link: the filter follows the amplitude envelope", () => {
  // A quick separate filter envelope (5 ms decay) against the amplitude envelope (25 ms hold, then a decay).
  const base = { ...SYNC, bpm: 145, cutoff: 80, env_amount: 6000, reso: 0.2, sustain: 0.1, sync_decay: 0.7, sync_release: 0.2, wave: 0, filter_decay: 0.005 };
  const bright = (x: Float32Array, a: number, b: number) => { // rms of the first difference over the rms: a brightness measure (about one period of the note per window)
    const from = Math.round(a * SR / 1000), to = Math.round(b * SR / 1000);
    const d = new Float32Array(to - from).map((_, k) => x[from + k]! - x[from + k - 1]!);
    return rms(d, 0, d.length) / rms(x, from, to);
  };
  const frames = Math.round(stepFrames(145) * 1.2);
  const linked = run({ ...base, env_link: 1 }, [on(31, 0)], frames);
  const free = run({ ...base, env_link: 0 }, [on(31, 0)], frames);
  it("link on: bright while the amplitude holds, dark once it has decayed", () => {
    expect(bright(linked, 5, 25)).toBeGreaterThan(2 * bright(linked, 80, 100));
  });
  it("link off: the 5 ms filter envelope has closed the filter by then, the linked one has not", () => {
    expect(bright(linked, 5, 25)).toBeGreaterThan(3 * bright(free, 5, 25));
  });
  it("link off: the amplitude shape does not reach the filter (another sync_decay, same brightness)", () => {
    const other = run({ ...base, env_link: 0, sync_decay: 0.1 }, [on(31, 0)], frames);
    expect(Math.abs(bright(other, 40, 60) / bright(free, 40, 60) - 1)).toBeLessThan(0.05);
  });
});

describe("changing a setting during a note does not step", () => {
  const WINDOW = 64, CLICK_LIMIT = 2; // as in smoothing.test.ts
  const maxJump = (x: Float32Array, from: number, n = WINDOW) => { let m = 0; for (let k = from; k < from + n; k++) m = Math.max(m, Math.abs(x[k]! - x[k - 1]!)); return m; };
  const peakAt = (x: Float32Array, from: number, span: number) => { let b = from; for (let k = from; k < from + span; k++) if (Math.abs(x[k]!) > Math.abs(x[b]!)) b = k; return b; };
  const quiet = { ...SYNC, bpm: 145, cutoff: 40, env_amount: 0, reso: 0, sustain: 0.6 }; // a low, smooth note, so its own edges cannot hide a click
  const cases: { name: string; base: Record<string, number>; param: string; to: number; at: number }[] = [
    { name: "hold shortened during the hold", base: { ...quiet, hold: 0.06 }, param: "hold", to: 0.005, at: 1500 },
    { name: "hold lengthened during the decay", base: { ...quiet, hold: 0.005 }, param: "hold", to: 0.06, at: 2500 },
    { name: "sync_decay during the decay", base: { ...quiet, sync_decay: 0.8, sync_release: 0.1 }, param: "sync_decay", to: 0.1, at: 2500 },
    { name: "sync_release before the release", base: { ...quiet, sync_release: 0.1 }, param: "sync_release", to: 0.9, at: 3500 },
    { name: "sync_release lengthened during the release", base: { ...quiet, sync_release: 0.3 }, param: "sync_release", to: 0.9, at: 4300 },
    { name: "sync switched on during the sustain (the note is past its step: it releases)", base: { ...quiet, sync: 0 }, param: "sync", to: 1, at: 9000 },
    { name: "sync switched off during the forced release", base: { ...quiet, sync_release: 0.5 }, param: "sync", to: 0, at: 4300 },
    { name: "bpm sped up past the note's age (the note releases)", base: quiet, param: "bpm", to: 400, at: 3000 },
    { name: "bpm slowed during the release", base: { ...quiet, sync_release: 0.5 }, param: "bpm", to: 60, at: 4300 },
    { name: "env_link switched on", base: { ...SYNC, bpm: 145, cutoff: 200, env_amount: 800 }, param: "env_link", to: 1, at: 3000 },
  ];
  for (const c of cases) {
    it(c.name, () => {
      const frames = c.at + 6000;
      const ref = run(c.base, [on(31, 0)], frames);
      const step = peakAt(ref, c.at, 900);
      const moved = run(c.base, [on(31, 0), param(c.param, c.to, step)], frames);
      const slope = maxJump(ref, step - 1200, 2400);
      expect(slope).toBeGreaterThan(0);
      expect(maxJump(moved, step) / slope).toBeLessThan(CLICK_LIMIT);
      expect(moved.some((v, k) => v !== ref[k])).toBe(true); // it does something
    });
  }
});

describe("the tempo reaches the bass, and a tempo point changes the step", () => {
  const n = (id: string, start: number) => ({ id, pitch: 31, start, duration: 2, velocity: 0.9, slide: false });
  const song = Song.parse({
    schemaVersion: 1, id: "t", title: "Tempo", created: "x", updated: "x", tempo: [{ beat: 0, bpm: 145 }, { beat: 4, bpm: 160 }],
    channels: [{ id: "bass", name: "Bass", kind: "instrument", instrument: { nodes: [{ id: "inst", module: { id: "psybass", version: "0.3.0" }, state: { params: { ...SYNC, cutoff: 300 } } }] } }],
    patterns: [{ id: "p", kind: "midi", name: "P", lengthBeats: 8, notes: { bass: [n("a", 1), n("b", 5)] } }],
    lanes: [{ id: "L", blocks: [{ id: "blk", pattern: "p", start: 0, length: 8 }] }],
  });
  const compiled = compileSong(song, installedModules());
  it("bpm events go to the bass at the window start and at the tempo point (a window is self-contained)", () => {
    const bpm = (a: number, b: number) => songEvents(song, compiled, a, b, SR).filter((e) => e.param === "bpm").map((e) => [e.key, e.value]);
    expect(bpm(0, 8)).toEqual([["bass/inst", 145], ["bass/inst", 160]]);
    expect(bpm(6, 8)).toEqual([["bass/inst", 160]]);
  });
  it("the note before the tempo point ends 15000/145 ms after its start, the one after it 15000/160 ms", () => {
    const core = new EngineCore({ ...compiled.program, modules: loadModules(compiled.types) }, SR);
    core.push(songEvents(song, compiled, 0, 8, SR));
    const x = render(core, Math.round(SR * 8 * 60 / 150));
    const at = (beat: number) => Math.round((beat <= 4 ? beat * 60 / 145 : 4 * 60 / 145 + (beat - 4) * 60 / 160) * SR);
    const a = at(1), b = at(5);
    const endA = lastAbove(x.subarray(0, at(3)), a, 1e-5) - a, endB = lastAbove(x, b, 1e-5) - b;
    expect(Math.abs(endA - stepFrames(145))).toBeLessThan(128);
    expect(Math.abs(endB - stepFrames(160))).toBeLessThan(128);
    expect(endA - endB).toBeGreaterThan(300); // 103.4 ms against 93.75 ms is 465 frames
  });
});
