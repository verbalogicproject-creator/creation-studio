// Psy Bass 0.4.0 contracts: bit-identical to the frozen 0.3.0 build at the new parameters' defaults, finite at extremes,
// click-free changes. No measured level or CPU numbers are pinned.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
// @ts-expect-error Faust's JS compiler helper has no declarations.
import compile from "@grame/faustwasm/src/faust2wasmFiles.js";
import { openInstance, parameterList, type FaustMetaJson } from "../scripts/facts.ts";
import { describe, expect, it } from "vitest";
import { fixture030, renderPsybass, SR, wamPsybass, type Note } from "../scripts/psybass-render.ts";

const soundsDir = path.resolve(import.meta.dirname, "../../../apps/web/public/sounds/psybass");
const sounds = fs.readdirSync(soundsDir).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(fs.readFileSync(path.join(soundsDir, f), "utf8")) as { id: string; module: { version: string }; params: Record<string, number>; tags?: string[] });
const NEW = /^(supersaw|super_|v2_)/;
const legacy = sounds.filter((s) => !Object.keys(s.params).some((k) => NEW.test(k)));
// A bass line with slides, overlaps and a chord, 1/16 grid at 145 BPM.
const step = 15 / 145;
const line: Note[] = [31, 31, 43, 31, 34, 31, 43, 36, 31, 31, 38, 31].map((p, i) => ({ start: i * step, duration: step * 0.9, pitch: p }));
line.push({ start: 12 * step, duration: 0.5, pitch: 31 }, { start: 12 * step, duration: 0.5, pitch: 38 }, { start: 12 * step + 0.02, duration: 0.4, pitch: 46 });

const identical = (a: Float32Array, b: Float32Array) => Buffer.compare(Buffer.from(a.buffer, a.byteOffset, a.byteLength), Buffer.from(b.buffer, b.byteOffset, b.byteLength)) === 0;

describe("Psy Bass 0.4.0 against the frozen 0.3.0 build", () => {
  it("is sample-for-sample identical at the defaults of the new parameters", async () => {
    // Six factory Sounds are still 0.3.0 after the two Punchy Sounds were removed (blind listening, LABS §128).
    expect(legacy.length).toBeGreaterThanOrEqual(6);
    for (const params of [{}, ...legacy.map((s) => s.params), { sync: 1, drive: 0.5, sub: 0.6, wave: 0.4, pulse_width: 0.2 }]) {
      const old = await renderPsybass(fixture030, line, 3, params), now = await renderPsybass(wamPsybass, line, 3, params);
      expect(old[0]!.some((x) => x !== 0)).toBe(true);
      expect(identical(old[0]!, now[0]!)).toBe(true);
      expect(identical(old[1]!, now[1]!)).toBe(true);
    }
  });
  it("is still identical when the dormant parameters are moved but not enabled", async () => {
    const base = { sync: 1, env_link: 1, hold: 0.025 };
    const old = await renderPsybass(fixture030, line, 2, base);
    const now = await renderPsybass(wamPsybass, line, 2, { ...base, super_detune: 40, super_voices: 7, v2_semi: -12, v2_wave: 2, v2_cutoff: 3000, v2_level: 6, v2_drive: 1 });
    expect(identical(old[0]!, now[0]!)).toBe(true);
  });
});

describe("switching a branch off", () => {
  // Voice 2 loud, its filter open and bright, a high-ish note: switch off at 24 phases across a few periods; the biggest step in the next 50 ms
  // must not exceed the waveform's own steepest step (before the change) by more than a little.
  const held: Note[] = [{ start: 0, duration: 1.5, pitch: 48 }];
  const maxStep = (x: Float32Array, from: number, to: number) => { let m = 0; for (let i = Math.floor(from * SR) + 1; i < Math.floor(to * SR); i++) m = Math.max(m, Math.abs(x[i]! - x[i - 1]!)); return m; };
  for (const [name, base, off] of [
    ["v2_on", { v2_on: 1, v2_level: 6, v2_cutoff: 8000, v2_env_amount: 0, v2_reso: 0.2, level: -40 }, { v2_on: 0 }],
    ["supersaw", { supersaw: 1, super_voices: 7, cutoff: 8000, env_amount: 0, level: 0 }, { supersaw: 0 }],
  ] as const) {
    it(`${name} off does not tick at any phase`, async () => {
      const p = { sustain: 1, ...base };
      const [steady] = await renderPsybass(wamPsybass, held, 1.2, p);
      const own = maxStep(steady!, 0.3, 1.0);
      let worst = 0;
      for (let k = 0; k < 24; k++) { const [m] = await renderPsybass(wamPsybass, held, 1.2, p, [{ at: 0.5 + k * 0.0007, params: off }]); worst = Math.max(worst, maxStep(m!, 0.49, 0.56)); }
      expect(worst).toBeLessThan(own * 1.25 + 0.01);
    });
  }
});

describe("the Psy Bass 0.4.0 factory Sounds", () => {
  const desc = JSON.parse(fs.readFileSync(path.join(wamPsybass, "descriptor.json"), "utf8")) as { version: string; parameters: { name: string; min: number; max: number; step?: number }[] };
  const fresh = sounds.filter((s) => Object.keys(s.params).some((k) => NEW.test(k)));
  it("are four, on the current version, inside every parameter's range and step", () => {
    expect(fresh).toHaveLength(4);
    for (const s of fresh) {
      expect(s.module.version).toBe(desc.version);
      for (const [k, v] of Object.entries(s.params)) {
        const p = desc.parameters.find((x) => x.name === k);
        expect(p, `${s.id}: ${k}`).toBeDefined();
        expect(v, `${s.id}: ${k}`).toBeGreaterThanOrEqual(p!.min);
        expect(v, `${s.id}: ${k}`).toBeLessThanOrEqual(p!.max);
        if (p!.step !== undefined && p!.step >= 1) expect(Number.isInteger((v - p!.min) / p!.step), `${s.id}: ${k}`).toBe(true);
      }
    }
  });
  it("sound, finite and not clipping on a bass line", async () => {
    for (const s of fresh) {
      const [l] = await renderPsybass(wamPsybass, line.slice(0, 12), 3, s.params); // the single-note line (the chord at its end stacks voices)
      let peak = 0;
      for (const x of l!) { expect(Number.isFinite(x)).toBe(true); peak = Math.max(peak, Math.abs(x)); }
      expect(peak, s.id).toBeGreaterThan(0.01);
      expect(peak, s.id).toBeLessThan(1);
    }
  });
});

describe("Psy Bass 0.4.0 quality", () => {
  it("stays finite, bounded and free of subnormals for 60 s at the extremes", async () => {
    const long: Note[] = Array.from({ length: 240 }, (_, i) => ({ start: i * 0.25, duration: i % 7 === 0 ? 0.6 : 0.2, pitch: 24 + ((i * 7) % 40) }));
    for (const params of [
      { supersaw: 1, super_voices: 7, super_detune: 50, v2_on: 1, v2_wave: 2, v2_semi: 24, v2_fine: 100, v2_reso: 0.95, v2_cutoff: 8000, v2_env_amount: 8000, v2_drive: 1, v2_level: 6, reso: 0.95, drive: 1, env_amount: 8000, sub: 1, level: 6 },
      { supersaw: 0.5, super_voices: 3, v2_on: 1, v2_wave: 1, v2_semi: -24, v2_fine: -100, v2_cutoff: 40, v2_reso: 0.95, cutoff: 40, sync: 1, env_link: 1 },
    ]) {
      const [l] = await renderPsybass(wamPsybass, long, 60, params);
      let peak = 0, bad = 0, sub = 0;
      for (const x of l) { if (!Number.isFinite(x)) bad++; else { peak = Math.max(peak, Math.abs(x)); if (x !== 0 && Math.abs(x) < 1.2e-38) sub++; } }
      expect(bad).toBe(0);
      expect(sub).toBe(0);
      expect(peak).toBeLessThan(40);
      expect(peak).toBeGreaterThan(0);
    }
  }, 180_000);

  // A held note; one parameter changes at t = 0.5 s. The biggest sample step after the change must stay within a small factor of the
  // steepest step of the same render without the change (the waveform's own edges, before or after the change), so no new click is introduced.
  const held: Note[] = [{ start: 0, duration: 1.5, pitch: 36 }];
  const maxStep = (x: Float32Array, from: number, to: number) => { let m = 0; for (let i = Math.floor(from * SR) + 1; i < Math.floor(to * SR); i++) m = Math.max(m, Math.abs(x[i]! - x[i - 1]!)); return m; };
  const cases: [string, Record<string, number>, Record<string, number>][] = [
    ["supersaw 0 to 1", {}, { supersaw: 1 }],
    ["supersaw 1 to 0", { supersaw: 1 }, { supersaw: 0 }],
    ["v2_on 0 to 1", { v2_semi: 12 }, { v2_on: 1 }],
    ["v2_on 1 to 0", { v2_on: 1 }, { v2_on: 0 }],
    ["v2_semi 12 to 7", { v2_on: 1 }, { v2_semi: 7 }],
    ["v2_cutoff sweep", { v2_on: 1, v2_cutoff: 400 }, { v2_cutoff: 6000 }],
    ["v2_wave saw to square", { v2_on: 1 }, { v2_wave: 1 }],
  ];
  for (const [name, start, change] of cases) {
    it(`${name} is click-free`, async () => {
      const base = { cutoff: 600, env_amount: 0, sustain: 1, level: 0, v2_level: 0, ...start };
      const [before] = await renderPsybass(wamPsybass, held, 1.2, base), [end] = await renderPsybass(wamPsybass, held, 1.2, { ...base, ...change });
      const [moved] = await renderPsybass(wamPsybass, held, 1.2, base, [{ at: 0.5, params: change }]);
      const own = Math.max(maxStep(before!, 0.3, 1.1), maxStep(end!, 0.3, 1.1)), after = maxStep(moved!, 0.5, 0.6);
      expect(after).toBeLessThan(own * 1.6 + 0.02);
    });
  }
});

// Isolate the real recursive helper: the main oscillator otherwise masks its tail.
it("holdOff flushes its state to exact zero within 150 ms after disabling", async () => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "cs-psybass-holdoff-"));
  try {
    const source = fs.readFileSync(path.resolve(import.meta.dirname, "../dsp/psybass.dsp"), "utf8");
    const helper = source.match(/^holdOff\(on, x\).*$/m)![0];
    const flush = source.match(/^pb_zero\(x\).*$/m)?.[0] ?? "";
    const file = path.join(scratch, "holdoff.dsp");
    fs.writeFileSync(file, `import("stdfaust.lib");\n${flush}\n${helper}\non = checkbox("on");\nprocess = holdOff(on, _);\n`);
    await compile(file, scratch, ["-ftz", "2"], true);
    const meta = JSON.parse(fs.readFileSync(path.join(scratch, "dsp-meta.json"), "utf8")) as FaustMetaJson;
    const m = openInstance(fs.readFileSync(path.join(scratch, "dsp-module.wasm")), meta);
    const on = parameterList(meta).find((p) => p.name === "on")!.index;
    for (const value of [0.75, -0.75]) {
      m.set(on, 1); m.input(0).fill(value); m.compute();
      expect(m.output(0).every((x) => x === value)).toBe(true);
      m.set(on, 0); m.input(0).fill(0); m.compute();
      expect(Math.abs(m.output(0)[0]!)).toBeGreaterThan(Math.abs(value) * 0.9);
      for (let block = 1; block < Math.ceil(0.15 * SR / 128); block++) m.compute();
      expect(m.output(0).every((x) => x === 0)).toBe(true);
      m.compute(); expect(m.output(0).every((x) => x === 0)).toBe(true);
    }
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}, 120000);
