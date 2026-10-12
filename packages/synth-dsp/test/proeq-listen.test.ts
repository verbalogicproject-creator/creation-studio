// Pro EQ 0.2.0 Listen: 0 is the untouched 0.1.0 path; a band's region alone otherwise.
// Never pins measured levels: legacy equality is by bytes, the rest are generous inequalities.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
// @ts-expect-error untyped Faust helper
import faust2wasmFiles from "@grame/faustwasm/src/faust2wasmFiles.js";
import { openInstance, parameterList, type FaustMetaJson } from "../scripts/facts.ts";
// @ts-expect-error shared standalone generator is JavaScript
import { source } from "../../../tools/proeq/scripts/faust-source.mjs";

const SR = 48000, BLOCKS = 375;
const dir = path.resolve(import.meta.dirname, "../../../apps/web/public/wam/proeq");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "proeq-listen-"));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));
let legacyMeta: FaustMetaJson;
beforeAll(async () => {
  await faust2wasmFiles(path.join(import.meta.dirname, "fixtures/proeq-v0.1.0.dsp"), tmp, ["-ftz", "2"], true);
  legacyMeta = JSON.parse(fs.readFileSync(path.join(tmp, "dsp-meta.json"), "utf8"));
}, 120000);
const meta = JSON.parse(fs.readFileSync(path.join(dir, "dsp-meta.json"), "utf8")) as FaustMetaJson;
type Edits = Record<number, Record<string, number>>;
function render(params: Record<string, number>, signal: (c: number, n: number) => number, old = false, edits: Edits = {}) {
  const m = old ? legacyMeta : meta;
  const o = openInstance(fs.readFileSync(path.join(old ? tmp : dir, old ? "dsp-module.wasm" : "dsp-module-shared.wasm")), m);
  const names = new Map(parameterList(m).map(p => [p.name, p.index]));
  for (const [n, v] of Object.entries(params)) o.set(names.get(n)!, v);
  const out = [new Float32Array(BLOCKS * 128), new Float32Array(BLOCKS * 128)];
  for (let b = 0; b < BLOCKS; b++) {
    for (const [n, v] of Object.entries(edits[b] ?? {})) o.set(names.get(n)!, v);
    for (let c = 0; c < 2; c++) for (let i = 0; i < 128; i++) o.input(c)[i] = signal(c, b * 128 + i);
    o.compute();
    for (let c = 0; c < 2; c++) out[c]!.set(o.output(c), b * 128);
  }
  return out;
}
const mix = (c: number, n: number) => 0.12 * Math.sin(2 * Math.PI * (c ? 719 : 233) * n / SR) + 0.08 * Math.sin(2 * Math.PI * 1109 * n / SR) + 0.05 * Math.sin(2 * Math.PI * 6000 * n / SR);
const bytes = (x: Float32Array[]) => x.map(c => Buffer.from(c.buffer, c.byteOffset, c.byteLength));
const tone = (f: number) => (_c: number, n: number) => 0.5 * Math.sin(2 * Math.PI * f * n / SR);
/** RMS over the last second (the 20 ms crossfade and filter settle long before). */
const rms = (x: Float32Array) => { let s = 0; const a = x.length - SR; for (let i = a; i < x.length; i++) s += x[i]! * x[i]!; return Math.sqrt(s / SR); };
const db = (a: number, b: number) => 20 * Math.log10(a / b);

describe("Pro EQ 0.2.0 Listen", () => {
  it("is generated from the shared source, bumped to 0.2.0 with 0.1.0 compatible, and keeps every old parameter", () => {
    expect(fs.readFileSync(path.join(import.meta.dirname, "../dsp/proeq.dsp"), "utf8")).toBe(source({ host: true }));
    const d = JSON.parse(fs.readFileSync(path.join(dir, "descriptor.json"), "utf8"));
    expect(d.version).toBe("0.2.0");
    expect(d.compatibleVersions).toEqual(["0.1.0"]);
    expect(d.parameters.find((p: { name: string }) => p.name === "listen")).toMatchObject({ min: 0, max: 8, default: 0, step: 1 });
    const now = parameterList(meta);
    for (const old of parameterList(legacyMeta)) {
      const p = now.find(p => p.name === old.name)!;
      expect(p, old.name).toBeTruthy();
      expect({ ...p, index: 0 }).toEqual({ ...old, index: 0 });
    }
    expect(now.length).toBe(parameterList(legacyMeta).length + 1);
  });
  it("with listen 0 is bit-identical to the v0.1.0 module, through type edits, bypass and the listen release", () => {
    const params = { b1_on: 1, b1_type: 4, b1_freq: 90, b1_slope: 3, b2_on: 1, b2_gain: 5, b2_freq: 300, b3_on: 1, b3_type: 5, b3_freq: 2000, b3_q: 4, b5_on: 1, b5_type: 1, b5_gain: -6, b5_freq: 800, b8_on: 1, b8_type: 3, b8_freq: 9000, b8_stereo: 1, output: -2 };
    const edits: Edits = { 40: { b2_type: 2, b2_gain: -4 }, 80: { b4_on: 1, b4_gain: 7 }, 120: { bypass: 1 }, 160: { bypass: 0, b1_slope: 1 } };
    expect(bytes(render(params, mix))).toEqual(bytes(render(params, mix, true)));
    expect(bytes(render(params, mix, false, edits))).toEqual(bytes(render(params, mix, true, edits)));
    // Neutral stays neutral.
    expect(bytes(render({}, mix))).toEqual(bytes(render({}, mix, true)));
    // A listen that is released returns to the legacy bytes once the fade is gone (200 ms later and on).
    const released = render(params, mix, false, { 10: { listen: 2 }, 100: { listen: 0 } });
    const legacy = render(params, mix, true, {});
    const from = 100 * 128 + SR / 2;
    for (let c = 0; c < 2; c++) expect(bytes([released[c]!.subarray(from)])).toEqual(bytes([legacy[c]!.subarray(from)]));
  });
  it("a bell band's listen passes its own frequency and rejects far-away sines by at least 20 dB", () => {
    const p = { b3_on: 1, b3_type: 0, b3_freq: 2000, b3_q: 4, b3_gain: 9, listen: 3 };
    const at = rms(render(p, tone(2000))[0]!), dry = rms(render({}, tone(2000))[0]!);
    expect(Math.abs(db(at, dry))).toBeLessThan(1.5);
    for (const f of [150, 400, 9000, 16000]) expect(db(rms(render(p, tone(f))[0]!), at), `${f} Hz`).toBeLessThan(-20);
    // Listening works when the band is off and ignores bypass and trim.
    const q = { ...p, b3_on: 0, bypass: 1, output: -12 };
    expect(db(rms(render(q, tone(150))[0]!), rms(render(q, tone(2000))[0]!))).toBeLessThan(-20);
    // The other bands do not leak into the listened one.
    const r = { ...p, b1_on: 1, b1_gain: 12, b1_type: 1, b1_freq: 200 };
    expect(db(rms(render(r, tone(150))[0]!), at)).toBeLessThan(-20);
  });
  it("listening to a notch uses the same band-pass; shelves and cuts hear the region they touch, never louder than the input", () => {
    const notch = { b4_on: 1, b4_type: 5, b4_freq: 1500, b4_q: 3, listen: 4 };
    expect(db(rms(render(notch, tone(100))[0]!), rms(render(notch, tone(1500))[0]!))).toBeLessThan(-20);
    const lowShelf = { b1_on: 1, b1_type: 1, b1_freq: 300, b1_gain: 12, listen: 1 };
    const lows = rms(render(lowShelf, tone(60))[0]!), highs = rms(render(lowShelf, tone(6000))[0]!);
    expect(db(highs, lows)).toBeLessThan(-20);
    expect(lows).toBeLessThan(0.5 / Math.SQRT2 * 1.15);
    const highShelf = { b8_on: 1, b8_type: 2, b8_freq: 5000, b8_gain: -12, listen: 8 };
    expect(db(rms(render(highShelf, tone(100))[0]!), rms(render(highShelf, tone(12000))[0]!))).toBeLessThan(-20);
    // A cut hears what it removes: a high-pass band hears the lows, a low-pass band the highs.
    const hpCut = { b1_on: 1, b1_type: 4, b1_freq: 200, listen: 1 };
    expect(db(rms(render(hpCut, tone(5000))[0]!), rms(render(hpCut, tone(40))[0]!))).toBeLessThan(-20);
    const lpCut = { b8_on: 1, b8_type: 3, b8_freq: 3000, listen: 8 };
    expect(db(rms(render(lpCut, tone(100))[0]!), rms(render(lpCut, tone(12000))[0]!))).toBeLessThan(-20);
    // Extreme Q on a bell stays at or under the input level.
    const sharp = { b2_on: 1, b2_freq: 1000, b2_q: 18, listen: 2 };
    expect(rms(render(sharp, tone(1000))[0]!)).toBeLessThan(rms(render({}, tone(1000))[0]!) * 1.1);
  });
  it("entering, leaving and re-entering listen (the listen path sleeps while off) never clicks", () => {
    const p = { b3_on: 1, b3_type: 0, b3_freq: 700, b3_q: 1, b3_gain: 6, b6_on: 1, b6_freq: 3000, b6_q: 2 };
    const edits: Edits = { 40: { listen: 3 }, 120: { listen: 0 }, 160: { listen: 6 }, 240: { listen: 0 }, 280: { listen: 3 } };
    const out = render(p, tone(700), false, edits)[0]!, plain = render(p, tone(700))[0]!;
    const step = (x: Float32Array) => { let m = 0; for (let i = 1; i < x.length; i++) m = Math.max(m, Math.abs(x[i]! - x[i - 1]!)); return m; };
    // A 700 Hz sine of 0.5 moves at most 0.5 * 2 * PI * 700 / SR per sample; a click is a jump several times that.
    expect(step(out)).toBeLessThan(2 * step(plain) + 0.02);
  });
});
