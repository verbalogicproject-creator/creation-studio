// Repeatable bare-WASM contracts and coherent 5 kHz folded-partial measurement.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { openInstance, parameterList, type FaustMetaJson } from "./facts.ts";
import { wamDir } from "../../synth/src/node/faust.ts";

export const DRIVE_MODES = ["Soft", "Tube", "Tape", "Hard", "Fold", "Bit"] as const;
export const SR = 48000, BLOCK = 128;
export function openDrive(params: Record<string, number> = {}, dir = join(wamDir, "drive")) {
  const meta = JSON.parse(readFileSync(join(dir, "dsp-meta.json"), "utf8")) as FaustMetaJson;
  const m = openInstance(readFileSync(join(dir, "dsp-module-shared.wasm")), meta);
  const names = new Map(parameterList(meta).map((p) => [p.name, p.index]));
  const set = (name: string, value: number) => {
    if (!names.has(name)) throw new Error(`Drive has no ${name}`);
    m.set(names.get(name)!, value);
  };
  for (const [k, v] of Object.entries(params)) set(k, v);
  return { ...m, setName: set };
}
export function renderDrive(m: ReturnType<typeof openDrive>, frames: number, input: (ch: number, at: number) => number) {
  const out = [new Float32Array(frames), new Float32Array(frames)];
  for (let at = 0; at < frames; at += BLOCK) {
    for (let ch = 0; ch < 2; ch++) for (let i = 0; i < BLOCK; i++) m.input(ch)[i] = input(ch, at + i);
    m.compute();
    for (let ch = 0; ch < 2; ch++) out[ch]!.set(m.output(ch).subarray(0, Math.min(BLOCK, frames - at)), at);
  }
  return out;
}
export const db = (x: number) => 20 * Math.log10(Math.max(1e-30, x));
export const rms = (x: Float32Array) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
export const peak = (x: Float32Array) => x.reduce((s, v) => Math.max(s, Math.abs(v)), 0);
function amplitude(x: Float32Array, hz: number) {
  let re = 0, im = 0;
  for (let i = 0; i < x.length; i++) { const p = 2 * Math.PI * hz * i / SR; re += x[i]! * Math.cos(p); im -= x[i]! * Math.sin(p); }
  return 2 * Math.hypot(re, im) / x.length;
}
export function aliasMeasurement(mode: number, dir?: string) {
  // 1 s coherent window after 1 s settling; full-scale 5 kHz and +24 dB drive.
  // True harmonics below Nyquist: 5/10/15/20 kHz. All other 1 kHz lattice bins
  // are folded partials. Report peak and energy relative to the fundamental.
  const signal = renderDrive(openDrive({ mode, drive: 24, mix: 1, tone: 0, bias: 0, auto: 0, low_cut: 20, high_cut: 20000 }, dir), 2 * SR,
    (_ch, at) => Math.sin(2 * Math.PI * 5000 * at / SR))[0]!.subarray(SR);
  const fundamental = amplitude(signal, 5000);
  const aliases = Array.from({ length: 23 }, (_, i) => (i + 1) * 1000).filter((hz) => hz % 5000 !== 0).map((hz) => ({ hz, amplitude: amplitude(signal, hz) }));
  const worst = aliases.reduce((a, b) => a.amplitude > b.amplitude ? a : b);
  return { mode: DRIVE_MODES[mode], fundamentalDbfs: db(fundamental), peakAliasDbc: db(worst.amplitude / fundamental), aliasRmsDbc: db(Math.sqrt(aliases.reduce((s, a) => s + a.amplitude ** 2, 0)) / fundamental), worstHz: worst.hz };
}
export function stabilityMeasurement(mode: number, high: boolean) {
  const m = openDrive({ mode, drive: 24, tone: high ? 6 : -6, bias: high ? 0.8 : -0.8, output: 12, mix: 1, auto: high ? 1 : 0, low_cut: high ? 2000 : 20, high_cut: high ? 2000 : 20000, bits: high ? 2 : 16, rate: high ? 1000 : 48000 });
  let nonfinite = 0, denormals = 0, max = 0, finalPeak = 0;
  // 40 s driven stereo signal + 20 s exact silence, bypassing engine retirement.
  for (let at = 0; at < 60 * SR; at += BLOCK) {
    for (let ch = 0; ch < 2; ch++) for (let i = 0; i < BLOCK; i++) m.input(ch)[i] = at < 40 * SR ? Math.sin((at + i) * (ch ? 0.723 : 0.057)) : 0;
    m.compute();
    for (let ch = 0; ch < 2; ch++) for (const v of m.output(ch)) {
      if (!Number.isFinite(v)) nonfinite++;
      if (v !== 0 && Math.abs(v) < 1.1754943508222875e-38) denormals++;
      max = Math.max(max, Math.abs(v));
      if (at >= 59 * SR) finalPeak = Math.max(finalPeak, Math.abs(v));
    }
  }
  return { mode: DRIVE_MODES[mode], extreme: high ? "high" : "low", seconds: 60, nonfinite, denormals, peak: max, finalPeak };
}
